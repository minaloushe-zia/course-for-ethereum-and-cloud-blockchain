const { execFile } = require("node:child_process");
const path = require("node:path");

const clockToleranceMs = 120_000;
const uploadToleranceMs = 30 * 60_000;
const panel = "Left front door";

function timing(role, data, now = Date.now()) {
    const received = new Date(now).toISOString();
    const event = data.eventTime || null;
    if (event && (typeof event !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event) ||
        !Number.isFinite(Date.parse(event)) || new Date(event).toISOString() !== event)) throw Error("Invalid UTC time.");
    const skew = Number.isSafeInteger(data.deviceTime) ? Math.round((data.deviceTime - now) / 1000) : null;
    return { received, skew, [role === "carrier" ? "deadline" : "intake"]: event };
}

function schedule(carrier, dealer) {
    const review = reason => ({ label: "Review timing manually", reason });
    if (!carrier?.deadline || !dealer?.intake) return review("Deadline or reported intake is missing.");
    if ([carrier, dealer].some(item => item.skew == null || Math.abs(item.skew) * 1000 > clockToleranceMs))
        return review("An inspector's device time is missing or differs from server time by more than two minutes.");

    const arrival = Date.parse(dealer.intake);
    const receipt = Date.parse(dealer.received);
    const deadlineReceipt = Date.parse(carrier.received);
    if (deadlineReceipt > receipt)
        return review("The deadline record arrived after the dealer's inspection.");
    if (arrival > receipt + clockToleranceMs)
        return review("Reported intake is after server receipt beyond the clock tolerance.");
    if (receipt - arrival > uploadToleranceMs)
        return review("The intake record was uploaded more than 30 minutes after reported arrival.");

    const delay = arrival - Date.parse(carrier.deadline);
    return { label: delay > 0 ? "Reported late by " + Math.ceil(delay / 60000) + " min" : "Reported on time" };
}

function compare(store, before, after) {
    const review = reason => ({ code: "manual", label: "Manual review needed", reason });
    if (!before || !after) return Promise.resolve(review("Two photos of the same panel and angle are required."));
    if (before.panel !== after.panel) return Promise.resolve(review("Both photos must identify the same body panel."));
    return new Promise(resolve => {
        const args = [path.join(__dirname, "../scripts/compare.py"), ...[before, after].map(photo => store.file(photo.sha256, photo.extension))];
        execFile(process.env.PYTHON || "python", args, { windowsHide: true, timeout: 8000 }, (error, output) => {
            if (error) return resolve(review("Photo comparison could not run."));
            try { resolve({ ...JSON.parse(output), panel: before.panel }); }
            catch { resolve(review("Photo comparison did not return a result.")); }
        });
    });
}

module.exports = { timing, schedule, compare, panel };
