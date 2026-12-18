const { execFile } = require("node:child_process");
const path = require("node:path");

function timing(role, data, now = Date.now()) {
    const received = new Date(now).toISOString();
    const event = data.eventTime || null;
    if (event && (typeof event !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event) ||
        !Number.isFinite(Date.parse(event)) || new Date(event).toISOString() !== event)) throw Error("Invalid UTC time.");
    const skew = Number.isSafeInteger(data.deviceTime) ? Math.round((data.deviceTime - now)/1000) : null;
    return { received, skew, [role === "carrier" ? "deadline" : "intake"]: event };
}

function schedule(a,b) {
    if (!a?.deadline || !b?.intake) return "Timing incomplete";
    if ([a,b].some(x => x.skew == null || Math.abs(x.skew)>120) || Date.parse(b.intake)>Date.parse(b.received)+120000)
        return "Review timing manually";
    const delay = Date.parse(b.intake)-Date.parse(a.deadline);
    return delay>0 ? "Reported late by "+Math.ceil(delay/60000)+" min" : "Reported on time";
}

function compare(store, a, b) {
    if (!a || !b) return "Two matching views needed for comparison.";
    return new Promise(resolve => {
        const args = [path.join(__dirname,"../scripts/compare.py"), ...[a,b].map(p => store.file(p.sha256,p.extension))];
        execFile(process.env.PYTHON || "python",args,{windowsHide:true,timeout:8000},(err,out) =>
            resolve(err ? "Comparison unavailable. Review manually." : out.trim()));
    });
}
module.exports = {timing,schedule,compare};
