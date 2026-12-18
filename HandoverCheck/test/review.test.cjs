const {test} = require("node:test");
const assert = require("node:assert/strict");
const {timing,schedule,compare} = require("../src/review.cjs");
test("on-time boundary, missing time and clock discrepancy",()=>{
    const now=Date.now(), t={deviceTime:now,eventTime:new Date(now).toISOString()};
    const a=timing("carrier",t,now);
    assert.equal(schedule(a,timing("dealer",t,now)),"Reported on time");
    assert.equal(schedule(a,timing("dealer",t,now+121000)),"Review timing manually");
    assert.equal(schedule(a,null),"Timing incomplete");
    assert.throws(()=>timing("dealer",{eventTime:"yesterday"}));
});
test("identical views and missing image",async()=>{
    const store={file:()=>require("node:path").join(__dirname,"../public/sample.png")};
    assert.match(await compare(store,{},{}),/No clear change/);
    assert.match(await compare(store,{},null),/Two matching/);
});
