const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const digest = buffer => "0x" + createHash("sha256").update(buffer).digest("hex");
const validDigest = value => typeof value === "string" && /^0x[0-9a-f]{64}$/.test(value);
const photoTypes = { png: "image/png", jpg: "image/jpeg" };
const text = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const attachmentLimit = 4 * 1024 * 1024;

function readPhotoType(bytes) {
    if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
    if (bytes.length > 4 && bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "jpg";
    throw new Error("Attach a PNG or JPEG photo.");
}

class EvidenceStore {
    constructor(root) { this.root = root; }

    file(hash, extension) {
        if (!validDigest(hash) || !["json", "html", "png", "jpg"].includes(extension)) throw new Error("Invalid content reference.");
        return path.join(this.root, hash.slice(2) + "." + extension);
    }

    async put(bytes, extension) {
        const hash = digest(bytes);
        const filename = this.file(hash, extension);
        await fs.mkdir(this.root, { recursive: true });
        const temp = path.join(this.root, randomUUID() + ".tmp");
        await fs.writeFile(temp, bytes, { flag: "wx" });
        try {
            await fs.link(temp, filename);
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            const existing = await fs.readFile(filename);
            if (digest(existing) !== hash) throw new Error("Stored content failed its integrity check.");
        } finally {
            await fs.unlink(temp);
        }
        return hash;
    }

    async get(hash, extension) {
        try { return await fs.readFile(this.file(hash, extension)); }
        catch (error) { if (error.code === "ENOENT") return null; throw error; }
    }

    async check(hash, extension) {
        let bytes;
        try { bytes = await this.get(hash, extension); }
        catch (error) {
            if (["EACCES", "EBUSY", "EIO", "EPERM", "ESTALE"].includes(error.code)) return { status: "unavailable" };
            throw error;
        }
        return { bytes, status: !bytes ? "missing" : digest(bytes) === hash ? "match" : "changed" };
    }

    async addPhoto(bytes) {
        if (bytes.length > attachmentLimit) throw new Error("The photo exceeds 4 MB.");
        const extension = readPhotoType(bytes);
        return { sha256: await this.put(bytes, extension), extension };
    }

    async addDocument(data) {
        const html = Buffer.from(reportHtml(data), "utf8");
        const documentSha256 = await this.put(html, "html");
        // Fixed field order. Hash the exact UTF-8 bytes served to the browser.
        const manifest = { schema: "handovercheck/report@1", ...data, documentSha256 };
        return this.put(Buffer.from(JSON.stringify(manifest), "utf8"), "json");
    }
}

function reportHtml(data) {
    const isFinal = data.kind === "final";
    const heading = isFinal ? "Joint Handover Report" : "Vehicle Inspection Report";
    const title = isFinal ? "Document v" + data.version : data.role + " inspection";
    const comparison = data.review?.comparison;
    const visualSummary = typeof comparison === "string" ? comparison :
        [comparison?.label, comparison?.panel, comparison?.region, comparison?.reason].filter(Boolean).join(" · ");
    const fields = [
        ["Case ID", data.caseId],
        ["Vehicle reference", data.vehicle || "See input inspection records"],
        ["Recorded by", data.author],
        ["Condition", data.condition],
        ["Agreed deadline (UTC)", data.timing?.deadline || data.review?.carrier?.deadline],
        ["Reported intake (UTC)", data.timing?.intake || data.review?.dealer?.intake],
        ["Server receipt (UTC)", data.timing?.received],
        ["Carrier inspection received (UTC)", data.review?.carrier?.received],
        ["Dealer inspection received (UTC)", data.review?.dealer?.received],
        ["Device minus server, seconds (approx.)", data.timing?.skew?.toString()],
        ["Schedule check", data.review?.schedule],
        ["Timing review reason", data.review?.scheduleReason],
        ["Photo comparison (experimental, confirm manually)", visualSummary],
        ["Inspector's confirmed classification", data.review?.visualDecision],
        ["Observations / agreed statement", data.notes],
        ["Revised from", data.previous],
        ["Carrier inspection package", data.sourceInspections?.carrier],
        ["Dealer inspection package", data.sourceInspections?.dealer]
    ].filter(([, value]) => value);
    const pictures = data.photos.map(photo => "<li>" + text(photo.label) +
        (photo.panel ? " · " + text(photo.panel) : "") + " · SHA-256 <code>" + text(photo.sha256) + "</code></li>").join("");
    return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
        text(heading + " " + title) + '</title><style>body{font:16px system-ui;color:#162333;margin:6vh auto;padding:0 24px;max-width:760px}dt{font-weight:700;margin-top:16px}dd{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}code{overflow-wrap:anywhere}small{color:#415468}</style>' +
        "<body><small>HANDOVERCHECK / INSPECTION RECORDS</small><h1>" + heading + "</h1><h2>" + text(title) + "</h2><dl>" +
        fields.map(([key, value]) => "<dt>" + key + "</dt><dd>" + text(value) + "</dd>").join("") + "</dl><h2>Evidence references</h2>" +
        (pictures ? "<ul>" + pictures + "</ul>" : "<p>No photos attached.</p>") +
        "<p>Approvals and integrity results are recorded separately on the verification page.</p></body></html>";
}

module.exports = { EvidenceStore, digest, validDigest, photoTypes, attachmentLimit };
