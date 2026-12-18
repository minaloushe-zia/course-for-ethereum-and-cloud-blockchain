const app = document.querySelector("#app");
const notice = document.querySelector("#notice");
const params = new URLSearchParams(location.search);
const view = { config: null, state: null, account: "", demoIndex: 0, contract: null };
const zero = "0x" + "0".repeat(64);
const conditionNames = ["Awaiting inspection", "No damage observed", "Scratch or damage observed"];
const eventNames = { HandoverOpened: "Case opened", InspectionSubmitted: "Inspection submitted",
    ReportProposed: "Document proposed", ReportApproved: "Document approved", HandoverClosed: "Handover signed off" };
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = value => value ? value.slice(0, 10) + "…" + value.slice(-6) : "";
const equal = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();

async function request(url, data) {
    const options = data === undefined ? undefined : data instanceof Blob ?
        { method: "POST", body: data } :
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Request failed.");
    return result;
}

function status(text) {
    notice.hidden = false;
    notice.textContent = text;
    clearTimeout(status.timer);
    status.timer = setTimeout(() => { notice.hidden = true; }, 6500);
}

function on(id, type, handler) {
    document.getElementById(id)?.addEventListener(type, handler);
}

function fileUrl(hash, extension) {
    return "/files/" + hash + "." + extension;
}

function reportUrl(state, item) {
    const query = new URLSearchParams({ case: state.id, version: item.version, digest: item.digest,
        network: view.config.chainId, contract: view.config.address });
    return "/verify?" + query;
}

function reviewHtml(r) {
    if (!r) return "";
    return '<section class="review"><h3>Inspection review</h3><p><strong>'+safe(r.schedule)+'</strong></p>'+
        '<p>Deadline (UTC) '+safe(r.carrier?.deadline || "unknown")+'<br>Reported intake (UTC) '+safe(r.dealer?.intake || "unknown")+'</p>'+
        '<p>Device minus server (approx.) · Carrier '+safe(r.carrier?.skew ?? "unknown")+' s · Dealer '+safe(r.dealer?.skew ?? "unknown")+' s</p>'+
        '<h3>Experimental photo comparison</h3><p>'+safe(r.comparison)+'</p><small>Synthetic training data. Check the same vehicle and angle. Pixel area cannot establish severity or liability.</small></section>';
}

async function rehearsal() {
    const id = ethers.utils.hexlify(ethers.utils.randomBytes(32));
    const accounts = view.config.accounts;
    await sendTransaction("openHandover", [id,accounts[1]],0);
    const now = Date.now();
    async function submit(account, fields) {
        const job = await request("/api/prepare",{id,address:accounts[account], ...fields});
        await sendTransaction(job.method,job.args,account);
        return job.digest;
    }
    for (const account of [0,1]) {
        const image = await fetch(account ? "/sample.png" : "/baseline.png");
        if (!image.ok) throw Error("Sample image missing");
        const photo = await request("/api/photo", await image.blob());
        await submit(account,{action:"inspect",vehicle:"DEMO-VIN-001",condition:account+1,photo,
            notes:account ? "Left front door scratch at intake." : "No damage observed.",
            eventTime:new Date(now-(account ? 5 : 20)*60000).toISOString(),deviceTime:Date.now()});
    }
    const digest = await submit(0,{action:"propose",notes:"Dealer reported a scratch at intake."});
    await sendTransaction("approveFinalReport",[id,1,digest],0);
    view.demoIndex=1;
    view.account=accounts[1];
    sessionStorage.setItem("handovercheck.wallet","1");
    await loadCase(id);
    status("Fictional case ready. Review the images and propose v2 as the dealer.");
}

function render() {
    const { config, state } = view;
    const role = state && (equal(view.account, state.parties.carrier) ? "carrier" :
        equal(view.account, state.parties.dealer) ? "dealer" : "");
    const selector = config.demo ?
        '<label for="account">Demo wallet</label><select id="account"><option value="0">Carrier wallet</option><option value="1">Dealer wallet</option><option value="2">Unassigned wallet</option></select>' :
        '<button id="connect" type="button">Connect wallet</button><span class="case-reference">' + safe(short(view.account)) + '</span>';
    app.innerHTML = '<section class="hero"><h1>Vehicle handover</h1><p>Compare the carrier’s and dealer’s inspections, then sign the same intake report.</p></section>' +
        '<div class="toolbar"><div>' + selector + '</div><form id="lookup"><input name="case" aria-label="Handover case ID" placeholder="Paste a handover case ID" required><button class="secondary">Open case</button></form>' +
        (config.demo ? '<button class="secondary" id="new-demo">New demo case</button><button id="rehearse">Start live demo</button>' : '') + '</div>' +
        (state ? renderCase(state, role) : renderCreate());
    if (config.demo) document.getElementById("account").value = String(view.demoIndex);

    on("account", "change", event => {
        view.demoIndex = Number(event.target.value);
        sessionStorage.setItem("handovercheck.wallet", String(view.demoIndex));
        view.account = config.accounts[view.demoIndex];
        render();
    });
    on("connect", "click", () => task(async () => { await connectWallet(); render(); }));
    on("lookup", "submit", event => {
        event.preventDefault();
        task(() => loadCase(new FormData(event.currentTarget).get("case").trim()));
    });
    on("rehearse","click",()=>task(rehearsal));
    on("new-demo", "click", () => task(async () => {
        const id = ethers.utils.hexlify(ethers.utils.randomBytes(32));
        await sendTransaction("openHandover", [id, config.accounts[1]], 0);
        view.demoIndex = 0;
        sessionStorage.setItem("handovercheck.wallet", "0");
        view.account = config.accounts[0];
        await loadCase(id);
    }));
    on("create", "submit", event => {
        event.preventDefault();
        const dealer = new FormData(event.currentTarget).get("dealer").trim();
        task(async () => {
            if (!ethers.utils.isAddress(dealer)) throw new Error("Enter a valid dealer wallet address.");
            const id = ethers.utils.hexlify(ethers.utils.randomBytes(32));
            await sendTransaction("openHandover", [id, dealer]);
            await loadCase(id);
        });
    });
    on("sample", "click", () => {
        const form = document.getElementById("inspection");
        form.elements.vehicle.value = "DEMO-VIN-001";
        form.elements.condition.value = role === "carrier" ? "1" : "2";
        form.elements.notes.value = role === "carrier" ? "No damage observed during the carrier's visual inspection." :
            "A surface scratch was observed on the left front door at dealer intake.";
        form.dataset.sample = role === "dealer" ? "/sample.png" : "/baseline.png";
        form.elements.eventTime.value = new Date(Date.now()-(role==="carrier"?20:5)*60000).toISOString().slice(0,16);
        status(role === "dealer" ? "Sample scratch illustration attached. Submit to sign." : "Sample carrier inspection filled in.");
    });
    on("inspection", "submit", event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const sample = form.dataset.sample;
        task(async () => {
            const picked = data.get("photo");
            const blob = picked?.size ? picked : sample ?
                await (await fetch(sample)).blob() : null;
            const photo = blob ? await request("/api/photo", blob) : null;
            await prepareAndSend({ action: "inspect", deviceTime:Date.now(), eventTime:data.get("eventTime") ? new Date(data.get("eventTime")+"Z").toISOString() : null, condition: Number(data.get("condition")), vehicle: data.get("vehicle"), notes: data.get("notes"), photo });
        });
    });
    on("propose", "submit", event => {
        event.preventDefault();
        const notes = new FormData(event.currentTarget).get("notes");
        task(() => prepareAndSend({ action: "propose", notes }));
    });
}

function renderCreate() {
    return '<section class="card"><h2>Start a handover</h2><p>Connect as the carrier and enter the dealer’s wallet address.</p>' +
        '<form id="create"><label>Dealer wallet address<input name="dealer" required placeholder="0x…"></label>' +
        '<div class="actions"><button>Assign participants</button></div></form></section>';
}

function renderCase(state, role) {
    const label = state.closed ? "Signed off" : state.version ? "Awaiting approval" :
        state.disagreement ? "Review required" : "Inspections open";
    const both = state.inspections.carrier.condition && state.inspections.dealer.condition;
    const inspections = ["carrier", "dealer"].map(key => {
        const item = state.inspections[key];
        const title = key === "carrier" ? "Carrier" : "Dealer";
        return '<article class="observation"><h3>' + title + '</h3>' +
            '<p><strong>' + safe(conditionNames[item.condition]) + '</strong></p>' +
            (item.photo ? '<a href="'+fileUrl(item.photo.sha256,item.photo.extension)+'" target="_blank" rel="noopener"><img class="paired" src="'+fileUrl(item.photo.sha256,item.photo.extension)+'" alt="'+title+' evidence"></a>' : '') +
            (item.notes ? '<p>' + safe(item.notes) + '</p>' : '') +
            (item.document ? '<p><a href="' + fileUrl(item.document, "html") + '" target="_blank" rel="noopener">Open inspection document</a></p>' : '') +
            (item.status ? '<p class="muted">Integrity: ' + safe(item.status) + '</p>' : '') +
            '<p class="case-reference" title="' + safe(state.parties[key]) + '">' + safe(short(state.parties[key])) + '</p></article>';
    }).join("");
    const form = role && !state.closed && !state.inspections[role].condition ?
        '<form id="inspection" class="details"><h3>Submit inspection</h3><label>Vehicle reference<input name="vehicle" maxlength="32" required></label>' +
        '<label>'+(role==="carrier"?"Agreed delivery deadline":"Actual intake as reported")+' (UTC)<input type="datetime-local" name="eventTime" required></label>' +
        '<label>Condition<select name="condition"><option value="1">No damage observed</option><option value="2">Scratch or damage observed</option></select></label>' +
        '<label>Observations<textarea name="notes" maxlength="1600" required></textarea></label>' +
        '<label>Evidence photo (PNG or JPEG, optional)<input name="photo" type="file" accept="image/png,image/jpeg"></label>' +
        '<div class="actions"><button>Submit and sign</button>' +
        (view.config.demo ? '<button type="button" class="secondary" id="sample">Fill demo inspection</button>' : '') + '</div></form>' : "";
    const versions = [...state.reports].reverse().map(item => {
        const active = item.version === state.version;
        const versionStatus = active ? state.closed ? "Signed off" : "Active" : "Superseded";
        return '<article class="report-row"><h3>Document v' + item.version + ' <span class="status">' + versionStatus + '</span></h3>' +
            '<p>Carrier ' + (item.approvals & 1 ? "approved" : "pending") + ' · Dealer ' + (item.approvals & 2 ? "approved" : "pending") + '</p>' +
            '<a href="' + safe(reportUrl(state, item)) + '">Open document &amp; verification</a></article>';
    }).join("");
    const propose = role && both && !state.closed ?
        '<form id="propose"><label>Findings for document v' + (state.version + 1) +
        '<textarea name="notes" maxlength="1600" required placeholder="Record the agreed observations…"></textarea></label>' +
        '<div class="actions"><button>' + (state.version ? "Propose replacement" : "Propose document v1") + '</button></div></form>' : "";
    const history = [...state.history].reverse().map(event =>
        '<div class="history-row"><p><strong>' + safe(eventNames[event.action]) +
        (event.version ? ' · v' + event.version : '') + '</strong></p><p class="case-reference" title="' + safe(event.transaction) +
        '">Block ' + event.block + ' · ' + safe(short(event.transaction)) +
        (event.actor ? ' · ' + safe(equal(event.actor, state.parties.carrier) ? "Carrier" : "Dealer") : '') + '</p></div>').join("");
    return '<div class="layout"><section class="card"><div class="pill-row"><span class="status ' +
        (state.disagreement && !state.closed ? "warn" : "") + '">' + label +
        '</span></div><h2>Inspection comparison</h2><p class="case-reference">' + safe(state.id) +
        '</p><div class="observations">' + inspections + '</div>' + (Object.values(state.inspections).every(i=>i.status==="match") ? reviewHtml(state.review) : "") + form + '</section>' +
        '<div class="stack"><section class="card"><h2>Joint sign-off</h2><p>Both wallets must approve the same document. A replacement needs two new approvals.</p>' +
        (versions || '<p class="muted">No joint report has been proposed.</p>') + propose + '</section>' +
        '<section class="card"><h2>Audit history</h2>' + history + '</section></div></div>';
}

async function renderProof() {
    const caseId = params.get("case");
    const version = params.get("version");
    const digest = params.get("digest") || "";
    if (params.has("network") && Number(params.get("network")) !== view.config.chainId ||
        params.has("contract") && !equal(params.get("contract"), view.config.address)) {
        throw new Error("This QR belongs to a different chain or contract deployment.");
    }
    const proof = await request("/api/verify/" + encodeURIComponent(caseId) + "/" + encodeURIComponent(version) +
        "?digest=" + encodeURIComponent(digest));
    const { state, report, manifest, assets } = proof;
    const isActive = report.version === state.version;
    const roleBit = equal(view.account, state.parties.carrier) ? 1 : equal(view.account, state.parties.dealer) ? 2 : 0;
    const mayApprove = isActive && !state.closed && proof.status === "match" && roleBit && !(roleBit & report.approvals);
    const assetRows = assets.map((asset, index) => '<article class="report-row"><h3>' + safe(asset.label) +
        ' <span class="status ' + (asset.status === "match" ? "" : "bad") + '">' + safe(asset.status) + '</span></h3>' +
        (asset.status === "match" && asset.extension !== "html" ? '<img class="sample" alt="' + safe(asset.label) + '" src="' + fileUrl(asset.sha256, asset.extension) + '">' : '') +
        '<p class="case-reference">' + safe(asset.sha256) + '</p>' +
        (asset.extension !== "html" ? '<label>Check a local copy<input id="proof-file-' + index +
            '" type="file" accept="image/png,image/jpeg"></label><p id="proof-result-' + index + '" class="muted" aria-live="polite"></p>' : '') +
        '</article>').join("");
    const doc = assets.find(asset => asset.extension === "html" && asset.status === "match");
    const caseLink = '/?case=' + encodeURIComponent(state.id);
    app.innerHTML = '<p><a href="' + caseLink + '">← Back to the handover</a></p><section class="hero"><h1>Joint handover report v' +
        report.version + '</h1><p>' + (isActive ? state.closed ? "Signed off by both wallets" : "Active document awaiting sign-off" : "Superseded document") +
        '</p></section><div class="proof"><section class="card"><div class="pill-row"><span class="status ' +
        (proof.status === "match" ? "" : "bad") + '">Integrity: ' + safe(proof.status) + '</span></div>' +
        (proof.status==="match" ? reviewHtml(manifest.review) : '<p>Approval blocked. Check the source inspections and report files.</p>') +
        '<h2>Report &amp; evidence</h2><p>' + safe(manifest?.notes || "Document contents are unavailable.") +
        '</p><p class="case-reference">On-chain SHA-256 ' + safe(report.digest) + '</p>' +
        (doc ? '<div class="actions"><a class="button secondary" href="' + fileUrl(doc.sha256, "html") +
        '" target="_blank" rel="noopener">Open document</a><a class="button secondary" href="' + fileUrl(doc.sha256, "html") + '?download">Download document</a></div>' : '') +
        '<div class="details">' + assetRows + '</div><p class="muted">Integrity checks confirm file consistency. Vehicle condition and liability require separate assessment.</p></section>' +
        '<div class="stack"><section class="card"><h2>Approvals</h2><p>Carrier: ' + (report.approvals & 1 ? "approved" : "pending") +
        '<br>Dealer: ' + (report.approvals & 2 ? "approved" : "pending") + '</p>' +
        (view.config.demo ? '<label for="proof-wallet">Demo wallet</label><select id="proof-wallet"><option value="0">Carrier wallet</option><option value="1">Dealer wallet</option><option value="2">Unassigned wallet</option></select>' :
        '<button id="proof-connect" class="secondary">Connect wallet</button>') +
        (mayApprove ? '<p class="details"><button id="approve">Approve document v' + report.version + '</button></p>' : '') +
        '</section><section class="card"><h2>Verification QR</h2><img class="qr" alt="Verification QR for document v' + report.version +
        '" src="/qr/' + state.id + '/' + report.version + '.svg"><p class="muted">Opens this exact report version and its chain proof.</p></section></div></div>';
    if (view.config.demo) document.getElementById("proof-wallet").value = String(view.demoIndex);
    assets.forEach((asset, index) => on("proof-file-" + index, "change", async event => {
        const copy = event.currentTarget.files[0];
        const output = document.getElementById("proof-result-" + index);
        if (!copy) { output.textContent = ""; return; }
        if (copy.size > 4 * 1024 * 1024) { output.textContent = "Choose an image under 4 MB."; return; }
        try {
            const hash = ethers.utils.sha256(new Uint8Array(await copy.arrayBuffer()));
            output.textContent = hash === asset.sha256 ? "Local copy matches." : "Local copy digest does not match.";
        } catch { output.textContent = "Could not read this file."; }
    }));
    on("proof-wallet", "change", event => {
        view.demoIndex = Number(event.target.value);
        sessionStorage.setItem("handovercheck.wallet", String(view.demoIndex));
        view.account = view.config.accounts[view.demoIndex];
        task(renderProof);
    });
    on("proof-connect", "click", () => task(async () => { await connectWallet(); await renderProof(); }));
    on("approve", "click", () => task(async () => {
        const fresh = await request("/api/verify/"+state.id+"/"+report.version+"?digest="+report.digest);
        if (fresh.status!=="match" || fresh.state.closed || fresh.state.version!==report.version) {
            await renderProof();
            throw Error("Approval blocked. Check the current version and source evidence.");
        }
        await sendTransaction("approveFinalReport", [state.id, report.version, report.digest]);
        await renderProof();
    }));
}

async function loadCase(id) {
    const normalized = id.toLowerCase();
    view.state = await request("/api/case/" + encodeURIComponent(normalized));
    history.replaceState(null, "", "/?case=" + encodeURIComponent(normalized));
    render();
}

async function task(action) {
    if (view.busy) return;
    view.busy = true; app.inert = true; app.setAttribute("aria-busy","true");
    const controls = [...app.querySelectorAll("button, input, select, textarea")].filter(x => !x.disabled);
    controls.forEach(x => { x.disabled = true; });
    try { await action(); }
    catch (error) { status(error.reason || error.message); }
    finally { app.inert = false; app.setAttribute("aria-busy","false"); view.busy = false; controls.forEach(x => { x.disabled = false; }); }
}

async function connectWallet() {
    if (!window.ethereum) throw new Error("Install an Ethereum wallet extension to sign on this network.");
    const provider = new ethers.providers.Web3Provider(window.ethereum, "any");
    await provider.send("eth_requestAccounts", []);
    if ((await provider.getNetwork()).chainId !== view.config.chainId) throw new Error("Switch your wallet to chain " + view.config.chainId + ".");
    const signer = provider.getSigner();
    view.account = await signer.getAddress();
    view.contract = new ethers.Contract(view.config.address, view.config.abi, signer);
}

async function sendTransaction(method, args, account = view.demoIndex) {
    status("Submitting transaction…");
    let hash;
    if (view.config.demo) {
        hash = (await request("/api/demo/transaction", { method, args, account })).transaction;
    } else {
        if (!view.contract) await connectWallet();
        if ((await view.contract.provider.getNetwork()).chainId !== view.config.chainId) throw new Error("Wallet network changed. Reconnect.");
        const tx = await view.contract[method](...args);
        await tx.wait();
        hash = tx.hash;
    }
    status("Confirmed · " + short(hash));
}

async function prepareAndSend(data) {
    const result = await request("/api/prepare", { ...data, id: view.state.id, address: view.account });
    await sendTransaction(result.method, result.args);
    await loadCase(view.state.id);
}

async function initialize() {
    view.config = await request("/api/config");
    document.getElementById("network").textContent = (view.config.demo ? "Local Ethereum demo" : "Ethereum network") + " · " + view.config.chainId;
    if (view.config.demo) {
        const saved = Number(sessionStorage.getItem("handovercheck.wallet"));
        view.demoIndex = view.config.accounts[saved] ? saved : 0;
        view.account = view.config.accounts[view.demoIndex];
    }
    else if (window.ethereum?.on) {
        window.ethereum.on("accountsChanged", () => location.reload());
        window.ethereum.on("chainChanged", () => location.reload());
    }
    if (location.pathname === "/verify") await renderProof();
    else {
        const id = params.get("case") || view.config.caseId;
        if (id) await loadCase(id);
        else render();
    }
}

initialize().catch(error => {
    app.innerHTML = '<section class="card"><h1>Unable to load</h1><p>' + safe(error.message) + '</p><a href="/">Open HandoverCheck</a></section>';
}).finally(() => app.setAttribute("aria-busy", "false"));

