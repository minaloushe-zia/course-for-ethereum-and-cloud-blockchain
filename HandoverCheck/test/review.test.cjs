const {test} = require("node:test");
const assert = require("node:assert/strict");
const {timing,schedule,compare} = require("../src/review.cjs");
test("on-time boundary, missing time and clock discrepancy",()=>{
    const now=Date.now(), t={deviceTime:now,eventTime:new Date(now).toISOString()};
    const a=timing("carrier",t,now);
    const at = minute => new Date(now + minute * 60_000).toISOString();
    const timely = timing("dealer", { ...t, eventTime: at(-5) }, now);
    const late = timing("dealer", { deviceTime: now + 15 * 60_000, eventTime: at(15) }, now + 15 * 60_000);
    assert.equal(schedule(a, timing("dealer", t, now)).label, "Reported on time");
    assert.equal(schedule(a, timely).label, "Reported on time");
    assert.equal(schedule(a, late).label, "Reported late by 15 min");
    assert.match(schedule(a, timing("dealer", t, now + 121000)).reason, /device time/);
    assert.match(schedule(a, timing("dealer", { ...t, eventTime: at(-35) }, now)).reason, /uploaded/);
    assert.match(schedule({ ...a, received: at(1) }, timely).reason, /after the dealer/);
    assert.match(schedule(a, null).reason, /missing/);
    assert.throws(()=>timing("dealer",{eventTime:"yesterday"}));
});
test("identical views and missing image",async()=>{
    const store={file:()=>require("node:path").join(__dirname,"../public/sample.png")};
    assert.equal((await compare(store, {}, {})).code, "no_change");
    assert.match((await compare(store, {}, null)).reason, /Two photos/);
    assert.match((await compare(store, { panel: "Left front door" }, {})).reason, /same body panel/);
});
