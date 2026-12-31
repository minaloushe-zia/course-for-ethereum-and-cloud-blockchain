const { timing, schedule, compare, panel } = require("./review.cjs");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { ethers } = require("ethers");
const { compile, localChain } = require("./chain.cjs");
const { EvidenceStore, validDigest, photoTypes, attachmentLimit } = require("./evidence.cjs");

const root = path.join(__dirname, "..");
const zero = ethers.constants.HashZero;
const noAddress = ethers.constants.AddressZero;
const conditionNames = { 1: "No damage observed", 2: "Scratch or damage observed" };
const actionNames = { inspect: "submitInspection", propose: "proposeFinalReport", approve: "approveFinalReport" };
const allowedEvents = new Set(["HandoverOpened", "InspectionSubmitted", "ReportProposed", "ReportApproved", "HandoverClosed"]);
const visualDecisions = new Set(["No visible damage", "Normal wear", "Visible damage", "Further inspection required"]);
const json = (res, value, status = 200) => send(res, Buffer.from(JSON.stringify(value)), "application/json; charset=utf-8", status);

function send(res, value, type, status = 200) {
    res.writeHead(status, { "Content-Type": type, "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    res.end(value);
}

function fail(message, status = 400) {
    throw Object.assign(new Error(message), { status });
}

async function body(req, limit) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
        length += chunk.length;
        if (length > limit) fail("Request is too large.", 413);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function readJson(req) {
    const bytes = await body(req, 16 * 1024);
    try {
        const data = JSON.parse(bytes);
        if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
        return data;
    } catch { fail("Expected a JSON object."); }
}

function local(req) {
    return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
}

function guardWrite(req, demo) {
    const origin = req.headers.origin;
    if (origin) {
        const expected = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : null;
        const originUrl = new URL(origin);
        if (origin !== expected && originUrl.host !== req.headers.host) fail("Cross-origin write blocked.", 403);
    }
    if (demo && (!local(req) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host))) {
        fail("Demo writes are available on this computer only.", 403);
    }
}

function asText(value, limit, field) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > limit) fail(field + " is required, up to " + limit + " characters.");
    return value.trim();
}

function qrSvg(url) {
    return new Promise((resolve, reject) => {
        const processHandle = spawn(process.env.PYTHON || "python", [path.join(root, "scripts/qr.py")], { windowsHide: true });
        const output = [];
        processHandle.stdout.on("data", chunk => output.push(chunk));
        processHandle.stdin.on("error", reject);
        processHandle.on("error", reject);
        processHandle.on("close", code => code === 0 ? resolve(Buffer.concat(output)) :
            reject(new Error("Could not render QR. Install the Python requirements.")));
        processHandle.stdin.end(url);
    });
}

async function start(options = {}) {
    const demo = !process.env.RPC_URL;
    if (demo && process.env.CONTRACT_ADDRESS) throw new Error("An external contract address requires RPC_URL.");
    const artifact = compile();
    const data = options.data || process.env.HANDOVERCHECK_DATA || path.join(root, ".handovercheck");
    const store = new EvidenceStore(path.join(data, "objects"));
    const demoConfig = path.join(data, "demo.json");
    let chain;
    let demoCase;
    let contract;
    let firstBlock;
    await fs.mkdir(data, { recursive: true });

    if (demo) {
        const chainPath = path.join(data, "chain");
        await fs.mkdir(chainPath, { recursive: true });
        const seedPath = path.join(data, "demo-mnemonic");
        try { await fs.writeFile(seedPath, ethers.Wallet.createRandom().mnemonic.phrase, { flag: "wx", mode: 0o600 }); }
        catch (error) { if (error.code !== "EEXIST") throw error; }
        const mnemonic = (await fs.readFile(seedPath, "utf8")).trim();
        chain = await localChain(artifact, chainPath, mnemonic);
        let config;
        try { config = JSON.parse(await fs.readFile(demoConfig, "utf8")); }
        catch (error) { if (error.code !== "ENOENT") throw error; }

        if (config) {
            if ((await chain.provider.getCode(config.address)) === "0x") throw new Error("Demo chain and deployment metadata are out of sync. Choose a fresh HANDOVERCHECK_DATA directory.");
            contract = new ethers.Contract(config.address, artifact.abi, chain.provider);
            firstBlock = config.firstBlock;
            const state = await contract.getHandover(config.caseId);
            if (!state.carrier || state.carrier === noAddress) throw new Error("Saved demo case is missing from the chain.");
            demoCase = config.caseId;
        } else {
            const deployed = await chain.deploy();
            firstBlock = (await deployed.deployTransaction.wait()).blockNumber;
            contract = deployed.connect(chain.provider);
            demoCase = ethers.utils.id("HandoverCheck HC-001 " + randomUUID());
            await (await deployed.connect(chain.provider.getSigner(chain.addresses[0])).openHandover(demoCase, chain.addresses[1])).wait();
            await fs.writeFile(demoConfig, JSON.stringify({ address: contract.address, caseId: demoCase, firstBlock }), { flag: "wx" });
        }
    } else {
        const provider = new ethers.providers.JsonRpcProvider(process.env.RPC_URL);
        contract = new ethers.Contract(ethers.utils.getAddress(process.env.CONTRACT_ADDRESS), artifact.abi, provider);
        firstBlock = Number(process.env.DEPLOYMENT_BLOCK || 0);
        if (!Number.isSafeInteger(firstBlock) || firstBlock < 0) throw new Error("Invalid DEPLOYMENT_BLOCK.");
        if ((await provider.getCode(contract.address)) === "0x") throw new Error("No contract at CONTRACT_ADDRESS on the configured network.");
    }
    const chainId = (await contract.provider.getNetwork()).chainId;

    async function readLogs(topics, blockTag) {
        const logs = [];
        for (let from = firstBlock; from <= blockTag; from += 2000) {
            logs.push(...await contract.provider.getLogs({
                address: contract.address, topics, fromBlock: from, toBlock: Math.min(from + 1999, blockTag)
            }));
        }
        return logs;
    }

    async function buildReview(carrier, dealer) {
        const check = schedule(carrier.timing, dealer.timing);
        return { carrier: carrier.timing, dealer: dealer.timing, schedule: check.label, scheduleReason: check.reason,
            comparison: await compare(store, carrier.photo, dealer.photo) };
    }

    async function getCase(id, includeHistory = false) {
        if (!validDigest(id) || id === zero) fail("Invalid handover ID.");
        const blockTag = Number(await contract.provider.send("eth_blockNumber", []));
        const item = await contract.getHandover(id, { blockTag });
        if (item.carrier === noAddress) fail("Handover case not found.", 404);
        const parties = { carrier: item.carrier, dealer: item.dealer };
        const inspections = {};
        await Promise.all(Object.entries(parties).map(async ([role, address]) => {
            const value = await contract.getInspection(id, address, { blockTag });
            const manifest = value.digest === zero ? null : await manifestCheck(value.digest);
            const m = manifest?.manifest;
            if (m && (m.kind !== "inspection" || m.role !== role || m.caseId !== id || m.author !== address ||
                m.chainId !== chainId || m.contract !== contract.address || m.condition !== conditionNames[Number(value.condition)])) manifest.status = "changed";
            inspections[role] = { digest: value.digest, condition: Number(value.condition),
                notes: m?.notes || "", timing: m?.timing, vehicle: m?.vehicle,
                photo: manifest?.status === "match" ? m.photos[0] : undefined, status: manifest?.status,
                document: manifest?.assets.find(asset => asset.extension === "html" && asset.status === "match")?.sha256 };
        }));
        const version = item.activeVersion.toNumber();
        const reports = await Promise.all(Array.from({ length: version }, async (_, index) => {
            const row = await contract.getReport(id, index + 1, { blockTag });
            return { version: index + 1, digest: row.digest, approvals: Number(row.approvals) };
        }));
        let history = [];
        let review = null;
        if (includeHistory) {
            const topic = ethers.utils.hexZeroPad(id, 32);
            const logs = await readLogs([null, topic], blockTag);
            history = logs.map(log => {
                const event = contract.interface.parseLog(log);
                return { action: event.name, actor: event.args.participant,
                    version: event.args.version?.toNumber(), digest: event.args.digest,
                    transaction: log.transactionHash, block: log.blockNumber };
            }).filter(event => allowedEvents.has(event.action));
            if (version) review = (await manifestCheck(reports.at(-1).digest)).manifest?.review;
            else if (Object.values(inspections).every(item => item.status === "match") &&
                inspections.carrier.vehicle === inspections.dealer.vehicle) {
                review = await buildReview(inspections.carrier, inspections.dealer);
            }
        }
        return { id, parties, inspections, reports, review, version, blockTag, closed: item.closed,
            disagreement: !!(inspections.carrier.condition && inspections.dealer.condition &&
                inspections.carrier.condition !== inspections.dealer.condition), history };
    }

    async function manifestCheck(hash) {
        const checked = await store.check(hash, "json");
        if (checked.status !== "match") return { status: checked.status, assets: [] };
        const manifest = JSON.parse(checked.bytes);
        const assets = await Promise.all([
            { label: "Report document", sha256: manifest.documentSha256, extension: "html" }, ...manifest.photos
        ].map(async asset => ({ ...asset, status: (await store.check(asset.sha256, asset.extension)).status })));
        const status = ["changed", "missing", "unavailable"].find(value => assets.some(asset => asset.status === value)) || "match";
        return { manifest, assets, status };
    }

    async function verifyReport(id, version, pinned) {
        const state = await getCase(id);
        const report = state.reports[version - 1];
        if (!report) fail("Report version not found.", 404);
        if (pinned && report.digest !== pinned) fail("This QR does not match the report on this deployment.", 409);
        const checked = await manifestCheck(report.digest);
        const manifest = checked.manifest;
        if (checked.status !== "match") return { state, report, ...checked };
        if (Object.values(state.inspections).some(item => item.status === "unavailable"))
            return { state, report, status: "unavailable", assets: [], reason: "Source inspection temporarily unavailable" };
        if (["carrier","dealer"].some(role => state.inspections[role].status === "missing"))
            return { state, report, status:"missing", assets:[], reason:"Source inspection unavailable" };
        if (manifest && (manifest.caseId !== id || manifest.version !== version ||
            manifest.chainId !== chainId || manifest.contract !== contract.address || manifest.kind !== "final" ||
            manifest.previous !== (state.reports[version-2]?.digest || null) ||
            !["dealer","carrier"].every(role => manifest.sourceInspections?.[role] === state.inspections[role].digest &&
                manifest.vehicle === state.inspections[role].vehicle && state.inspections[role].status === "match") ||
            JSON.stringify(manifest.photos) !== JSON.stringify([state.inspections.carrier.photo,state.inspections.dealer.photo].filter(Boolean)))) {
            return { state, report, status: "changed", assets: [] };
        }
        return { state, report, ...checked };
    }

    async function approvalHistory(id, version, blockTag) {
        const filter = contract.filters.ReportApproved(id, version);
        const logs = await readLogs(filter.topics, blockTag);
        return Promise.all(logs.map(async log => {
            const { participant } = contract.interface.parseLog(log).args;
            const block = await contract.provider.getBlock(log.blockHash);
            return { participant, transaction: log.transactionHash,
                confirmedAt: block ? new Date(block.timestamp * 1000).toISOString() : null };
        }));
    }

    async function transactionStatus(hash) {
        const receipt = await contract.provider.getTransactionReceipt(hash);
        if (receipt) {
            if (receipt.to?.toLowerCase() !== contract.address.toLowerCase()) fail("Transaction is outside this deployment.", 404);
            return { status: receipt.status === 1 ? "confirmed" : "failed" };
        }
        const transaction = await contract.provider.getTransaction(hash);
        if (transaction && transaction.to?.toLowerCase() !== contract.address.toLowerCase())
            fail("Transaction is outside this deployment.", 404);
        return { status: transaction ? "pending" : "unknown" };
    }

    async function prepare(id, data) {
        const state = await getCase(id);
        const role = ["carrier", "dealer"].find(key => state.parties[key].toLowerCase() === String(data.address).toLowerCase());
        if (!role || state.closed) fail("Use an assigned wallet on an open case.", 403);
        const notes = asText(data.notes, 1600, "Report notes");
        const generic = { chainId, contract: contract.address, caseId: id, author: state.parties[role], role, notes };
        if (data.action === "inspect") {
            if (!conditionNames[data.condition] || !Number.isInteger(data.condition)) fail("Select a vehicle condition.");
            if (state.inspections[role].condition) fail("This wallet already submitted an inspection.");
            const photos = [];
            if (data.photo) {
                const extension = data.photo.extension;
                const sha256 = data.photo.sha256;
                if (!photoTypes[extension] || !validDigest(sha256) || (await store.check(sha256, extension)).status !== "match") {
                    fail("The selected photo is unavailable or changed.");
                }
                if (data.panel && data.panel !== panel) fail("Select a supported body panel.");
                photos.push({ label: role + " photo", sha256, extension, panel: data.panel || undefined });
            }
            const hash = await store.addDocument({ ...generic, kind: "inspection", timing: timing(role,data),
                vehicle: asText(data.vehicle, 32, "Vehicle reference"), condition: conditionNames[data.condition], photos });
            return { method: actionNames.inspect, args: [id, data.condition, hash], digest: hash };
        }
        if (data.action !== "propose") fail("Unknown action.");
        if (!state.inspections.carrier.condition || !state.inspections.dealer.condition) fail("Both inspection records are required.");
        const carrier = state.inspections.carrier.digest;
        const dealer = state.inspections.dealer.digest;
        const records = await Promise.all([manifestCheck(carrier), manifestCheck(dealer)]);
        if (Object.values(state.inspections).some(row => row.status !== "match")) fail("Inspection identity or integrity mismatch.");
        if (records.some(record => record.status !== "match")) fail("Verify both inspection packages before proposing a report.");
        if (records[0].manifest.vehicle !== records[1].manifest.vehicle) fail("Vehicle references differ. Start a new case with a common vehicle reference.");
        const version = state.version + 1;
        const visualDecision = data.visualDecision;
        if (visualDecision && !visualDecisions.has(visualDecision)) fail("Select a valid inspector finding.");
        const review = await buildReview(state.inspections.carrier, state.inspections.dealer);
        if (visualDecision) review.visualDecision = visualDecision;
        const hash = await store.addDocument({ ...generic, kind: "final", review, vehicle: records[0].manifest.vehicle,
            version, previous: state.reports.at(-1)?.digest || null, condition: "Joint intake observations",
            sourceInspections: { carrier, dealer }, photos: records.flatMap(record => record.manifest.photos) });
        return { method: actionNames.propose, args: [id, version, hash], digest: hash };
    }

    const staticFiles = {
        "/": ["public/index.html", "text/html; charset=utf-8"],
        "/verify": ["public/index.html", "text/html; charset=utf-8"],
        "/app.js": ["public/app.js", "text/javascript; charset=utf-8"],
        "/style.css": ["public/style.css", "text/css; charset=utf-8"],
        "/baseline.png": ["public/baseline.png", "image/png"],
        "/sample.png": ["public/sample.png", "image/png"]
    };
    const vendor = path.join(path.dirname(require.resolve("ethers/package.json")), "dist/ethers.umd.min.js");
    async function handle(req, res) {
        try {
            const url = new URL(req.url, "http://localhost");
            const route = url.pathname;
            if (req.method === "POST") guardWrite(req, demo);
            else if (req.method !== "GET") fail("Method not allowed.", 405);

            if (req.method === "GET") {
                if (staticFiles[route]) {
                    const [file, type] = staticFiles[route];
                    return send(res, await fs.readFile(path.join(root, file)), type);
                }
                if (route === "/ethers.js") return send(res, await fs.readFile(vendor), "text/javascript; charset=utf-8");
                if (route === "/api/config") return json(res, { address: contract.address, chainId, abi: artifact.abi,
                    demo: demo && local(req), caseId: demoCase, accounts: demo && local(req) ? chain.addresses.slice(0, 3) : [] });
                const match = route.match(/^\/api\/case\/(0x[0-9a-f]{64})$/);
                if (match) return json(res, await getCase(match[1], true));
                const check = route.match(/^\/api\/verify\/(0x[0-9a-f]{64})\/([1-9]\d{0,7})$/);
                if (check) {
                    const version = Number(check[2]);
                    const proof = await verifyReport(check[1], version, url.searchParams.get("digest"));
                    const approvals = await approvalHistory(check[1], version, proof.state.blockTag);
                    return json(res, { ...proof, approvals });
                }
                const lookup = route.match(/^\/api\/transaction\/(0x[0-9a-f]{64})$/);
                if (lookup) return json(res, await transactionStatus(lookup[1]));
                const doc = route.match(/^\/files\/(0x[0-9a-f]{64})\.(html|png|jpg)$/);
                if (doc) {
                    const { status, bytes } = await store.check(doc[1], doc[2]);
                    if (status !== "match") fail("File integrity: " + status, { missing: 404, changed: 409, unavailable: 503 }[status]);
                    if (url.searchParams.has("download")) res.setHeader("Content-Disposition", 'attachment; filename="handovercheck-' + doc[1].slice(2, 14) + "." + doc[2] + '"');
                    return send(res, bytes, doc[2] === "html" ? "text/html; charset=utf-8" : photoTypes[doc[2]]);
                }
                const qr = route.match(/^\/qr\/(0x[0-9a-f]{64})\/([1-9]\d{0,7})\.svg$/);
                if (qr) {
                    const proof = await verifyReport(qr[1], Number(qr[2]), null);
                    const base = process.env.PUBLIC_URL || "http://" + req.headers.host;
                    const target = new URL("/verify", base);
                    target.search = new URLSearchParams({ case: qr[1], version: qr[2], digest: proof.report.digest, network: String(chainId), contract: contract.address });
                    return send(res, await qrSvg(target.href), "image/svg+xml; charset=utf-8");
                }
            }
            if (req.method === "POST") {
                if (route === "/api/photo") return json(res, await store.addPhoto(await body(req, attachmentLimit)));
                if (route === "/api/prepare") {
                    const data = await readJson(req);
                    return json(res, await prepare(data.id, data));
                }
                if (route === "/api/demo/transaction" && demo) {
                    const data = await readJson(req);
                    const signer = chain.addresses[data.account];
                    if (!signer || !["openHandover", ...Object.values(actionNames)].includes(data.method) || !Array.isArray(data.args)) fail("Invalid demo transaction.");
                    if (data.method === "approveFinalReport") {
                        const [id,v,digest] = data.args;
                        const proof = await verifyReport(id,Number(v),null);
                        if (proof.status !== "match") fail("Approval blocked. Recheck source records and files.",409);
                    }
                    const tx = await contract.connect(chain.provider.getSigner(signer))[data.method](...data.args);
                    if (data.broadcastOnly === true && data.method === "approveFinalReport")
                        return json(res, { transaction: tx.hash });
                    const receipt = await tx.wait();
                    return json(res, { transaction: receipt.transactionHash, gasUsed: receipt.gasUsed.toString() });
                }
            }
            fail("Page not found.", 404);
        } catch (error) {
            const message = error.error?.data?.reason || error.error?.message || error.reason || error.message;
            if (!res.headersSent) json(res, { error: String(message).slice(0, 280) }, error.status || 400);
        }
    }
    const server = http.createServer(handle);
    const host = options.host || process.env.HOST || "127.0.0.1";
    const port = options.port ?? Number(process.env.PORT || 4173);
    if (options.listen !== false) {
        await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(port, host, resolve);
        });
    }
    const actualPort = server.address()?.port ?? port;
    return { url: "http://" + (host === "0.0.0.0" ? "127.0.0.1" : host) + ":" + actualPort, demoCase, chain, store, handle,
        close: async () => {
            if (server.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
            if (chain) await chain.engine.disconnect();
        } };
}

if (require.main === module) {
    start().then(app => {
        console.log("HandoverCheck: " + app.url);
        const stop = () => app.close().catch(error => { console.error(error.message); process.exitCode = 1; });
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
    }).catch(error => { console.error(error.message); process.exit(1); });
}
module.exports = { start };
