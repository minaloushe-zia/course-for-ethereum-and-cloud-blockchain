const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { Readable } = require("node:stream");
const { start } = require("../src/server.cjs");
const { digest } = require("../src/evidence.cjs");

test("handover uses real EVM receipts, immutable report versions, and QR/evidence verification", async t => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "handovercheck-test-"));
    let server;
    t.after(async () => {
        if (server) await server.close();
        await fs.rm(dataDir, { recursive: true, force: true });
    });
    server = await start({ listen: false, data: dataDir });
    const id = server.demoCase;
    const base = () => server.url;
    async function callHttp(url, options = {}) {
        const target = new URL(url);
        const req = Readable.from(options.body ? [Buffer.from(options.body)] : []);
        req.method = options.method || "GET";
        req.url = target.pathname + target.search;
        req.headers = { host: target.host,
            ...Object.fromEntries(Object.entries(options.headers || {}).map(([name, value]) => [name.toLowerCase(), value])) };
        req.socket = { remoteAddress: "127.0.0.1" };
        const headers = new Headers();
        let responseStatus;
        let responseBody;
        await server.handle(req, {
            setHeader: (name, value) => headers.set(name, value),
            writeHead: (code, values) => {
                responseStatus = code;
                for (const [name, value] of Object.entries(values)) headers.set(name, value);
            },
            end: value => { responseBody = value; }
        });
        return new Response(responseBody, { status: responseStatus, headers });
    }
    async function api(route, input, expected = 200) {
        const options = input === undefined ? undefined : Buffer.isBuffer(input) ? { method: "POST", body: input } :
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) };
        const response = await callHttp(base() + route, options);
        const result = await response.json();
        assert.equal(response.status, expected, JSON.stringify(result));
        return result;
    }
    const read = () => api("/api/case/" + id);
    const verify = version => api("/api/verify/" + id + "/" + version);
    const config = await api("/api/config");
    const accounts = config.accounts;
    const tx = (account, method, args, status = 200) => api("/api/demo/transaction", { account, method, args }, status);
    const gas = {};
    const record = async (label, account, method, args) => {
        const result = await tx(account, method, args);
        assert.match(result.transaction, /^0x[a-f0-9]{64}$/);
        gas[label] = Number(result.gasUsed);
        return result;
    };
    const prepare = (account, input) => api("/api/prepare", { ...input, id, address: accounts[account] });
    const caseRoute = "/verify?case=" + id;
    assert.equal((await callHttp(base() + caseRoute)).status, 200);

    const before = await api("/api/photo",await fs.readFile(path.join(__dirname,"../public/baseline.png")));
    const now = Date.now();
    const carrier = await prepare(0, { action: "inspect", vehicle: "DEMO-VIN-001", condition: 1, photo:before, panel: "Left front door", deviceTime:now, eventTime:new Date(now-1200000).toISOString(), notes: "No damage observed." });
    await tx(2, carrier.method, carrier.args, 400);
    await record("carrier inspection", 0, carrier.method, carrier.args);
    await tx(0, carrier.method, carrier.args, 400);
    const sample = await fs.readFile(path.join(__dirname, "../public/sample.png"));
    const photo = await api("/api/photo", sample);
    assert.equal(photo.sha256, digest(sample));
    const dealer = await prepare(1, { action: "inspect", vehicle: "DEMO-VIN-001", condition: 2, deviceTime:Date.now(), eventTime:new Date(now-300000).toISOString(),
        notes: "Left front door scratch.", photo, panel: "Left front door" });
    await record("dealer inspection", 1, dealer.method, dealer.args);
    const initial = await read();
    assert.equal(initial.disagreement, true);
    assert.equal(initial.inspections.dealer.notes, "Left front door scratch.");
    assert.equal(initial.history.length, 3);
    assert.equal(initial.review.comparison.code, "possible_scratch");

    const v1 = await prepare(0, { action: "propose", notes: "Scratch reported at intake." });
    await record("propose v1", 0, v1.method, v1.args);
    const oldProof = await verify(1);
    assert.equal(oldProof.status, "match");
    assert.equal(oldProof.manifest.version, 1);
    const firstDoc = await callHttp(base() + "/files/" + oldProof.manifest.documentSha256 + ".html");
    assert.match(await firstDoc.text(), /Document v1/);
    assert.equal(oldProof.manifest.review.comparison.code, "possible_scratch");
    assert.equal(oldProof.manifest.review.comparison.panel, "Left front door");
    assert.equal(oldProof.manifest.review.schedule,"Reported late by 15 min");
    const src = server.store.file(initial.inspections.carrier.document,"html");
    const backup = await fs.readFile(src);
    await fs.unlink(src);
    assert.equal((await verify(1)).status,"missing");
    await tx(0,"approveFinalReport",[id,1,v1.digest],409);
    await fs.writeFile(src,backup);
    const approve1 = [id, 1, v1.digest];
    await tx(2, "approveFinalReport", approve1, 400);
    await record("carrier approves v1", 0, "approveFinalReport", approve1);
    await tx(0, "approveFinalReport", approve1, 400);
    assert.equal((await read()).closed, false);

    const v2 = await prepare(1, { action: "propose", visualDecision: "Visible damage", notes: "Left front door scratch observed. Both original inspections attached." });
    assert.notEqual(v2.digest, v1.digest);
    await record("propose v2", 1, v2.method, v2.args);
    let state = await read();
    assert.deepEqual(state.reports.map(row => row.approvals), [1, 0]);
    const approve2 = [id, 2, v2.digest];
    await tx(1, "approveFinalReport", approve1, 400);
    await tx(1, "approveFinalReport", [id, 2, v1.digest], 400);
    const rpc = server.chain.provider;
    await rpc.send("miner_stop", []);
    const pending = await api("/api/demo/transaction", { account: 1, method: "approveFinalReport", args: approve2, broadcastOnly: true });
    const receiptRoute = "/api/transaction/" + pending.transaction;
    assert.equal((await api(receiptRoute)).status, "pending");
    assert.equal((await verify(2)).report.approvals, 0);
    await rpc.send("evm_mine", []);
    assert.equal((await api(receiptRoute)).status, "confirmed");
    gas["dealer approves v2"] = (await rpc.getTransactionReceipt(pending.transaction)).gasUsed.toNumber();
    assert.equal((await read()).closed, false);
    await server.close();
    server = null;
    server = await start({ listen: false, data: dataDir });
    assert.equal((await api(receiptRoute)).status, "confirmed");
    const resumed = await verify(2);
    assert.equal(resumed.report.approvals, 2);
    assert.equal(resumed.state.closed, false);
    assert.equal(resumed.approvals[0].participant, accounts[1]);
    assert.match(resumed.approvals[0].confirmedAt, /^\d{4}-\d\d-\d\dT/);
    await record("carrier finalizes v2", 0, "approveFinalReport", approve2);
    state = await read();
    assert.equal(state.closed, true);
    assert.deepEqual(state.reports.map(row => row.approvals), [1, 3]);
    assert.equal(state.history.at(-1).action, "HandoverClosed");
    await tx(0, v2.method, [id, 3, v2.digest], 400);

    const proof = await verify(2);
    assert.equal(proof.manifest.previous, v1.digest);
    assert.equal(proof.status, "match");
    assert.equal(proof.manifest.review.visualDecision, "Visible damage");
    assert.equal(proof.manifest.review.schedule, "Reported late by 15 min");
    assert.deepEqual(proof.approvals.map(approval => approval.participant), [accounts[1], accounts[0]]);
    assert.equal((await verify(1)).approvals.length, 1);
    const doc = await callHttp(base() + "/files/" + proof.manifest.documentSha256 + ".html?download");
    assert.match(doc.headers.get("content-disposition"), /attachment/);
    assert.match(await doc.text(), /Document v2/);
    const qr = await callHttp(base() + "/qr/" + id + "/2.svg");
    assert.equal(qr.status, 200, await qr.clone().text());
    assert.match(await qr.text(), /<svg[\s>]/);
    assert.equal((await callHttp(base() + "/qr/" + id + "/1.svg")).status, 200);
    await api("/api/verify/" + id + "/2?digest=" + v1.digest, undefined, 409);

    const filename = server.store.file(photo.sha256, photo.extension);
    const originalGet = server.store.get;
    server.store.get = function (hash, extension) {
        if (hash === photo.sha256) throw Object.assign(new Error("Storage temporarily unavailable"), { code: "EIO" });
        return originalGet.call(this, hash, extension);
    };
    assert.equal((await verify(2)).status, "unavailable");
    server.store.get = originalGet;
    assert.equal((await verify(2)).status, "match");
    await fs.writeFile(filename, Buffer.concat([sample, Buffer.from("altered")]));
    assert.equal((await verify(2)).status, "changed");
    await fs.unlink(filename);
    assert.equal((await verify(2)).status, "missing");
    await fs.writeFile(filename, sample);

    const forbidden = await callHttp(base() + "/api/demo/transaction", {
        method: "POST", headers: { Origin: "https://different.example", "Content-Type": "application/json" },
        body: JSON.stringify({ account: 0, method: "approveFinalReport", args: approve2 })
    });
    assert.equal(forbidden.status, 403);

    await server.close();
    server = null;
    server = await start({ listen: false, data: dataDir });
    const restart = await read();
    assert.equal(restart.closed, true);
    assert.equal(restart.parties.carrier, accounts[0]);
    assert.equal((await verify(2)).status, "match");
    t.diagnostic("Measured local EVM gas: " + JSON.stringify(gas));
});
