/* Read-only tool-monitor presentation. No calls to providers, keys, storage or dispatch. */
(function(root) {
  "use strict";
  const LIMIT = 500, STATES = new Set(["connected","not_connected","blocked","not_checked","unavailable"]);
  const QUAL = new Set(["qualified","partial","not_tested","blocked","status_only"]);
  const MODE = new Set(["automatic","manual","account_page","fixture","unknown"]);
  const TYPES = new Set(["used_percent","remaining_credits","remaining_downloads","remaining_turns"]);
  const CHECK_URL = Object.freeze({suno:"https://suno.com/account",claude:"https://claude.ai/settings/usage",chatgpt:"https://chatgpt.com/codex/settings/usage"});
  const NEXT = Object.freeze({
    "Not allowed":"Use ChatGPT for this research; Claude must not use this tool.",
    "Blocked":"Ask the network to explain what stopped this tool.",
    "Needs access check":"Ask the network to check the connection.",
    "Needs fresh reading":"Check account usage again before any work starts.",
    "Plan ended":"Check the account plan before using this tool again.",
    "Needs capacity check":"Check remaining usage and make sure extra charges are off.",
    "Status checks only":"The connection works. Analysis still needs testing.",
    "Needs testing":"The network needs to test this tool before using it for real work.",
    "Qualified for approved tasks":"Use this tool only for work within the agreed limits."
  });
  const safe = (x, max=160) => typeof x === "string" ? x.trim().slice(0,max) : "";
  const iso = x => typeof x === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(x) && Number.isFinite(Date.parse(x)) ? x : null;
  const age = (at, now, ttl) => !at || Date.parse(at)>now ? "unknown" : now-Date.parse(at)>ttl*1000 ? "stale" : "fresh";
  function normalize(payload, now=Date.now()) {
    if (!payload || payload.schema_version!==1 || !Array.isArray(payload.tools) || payload.tools.length>LIMIT) return {available:false,rows:[],message:"Tool readings are not connected to the hub yet."};
    const seen = new Set(), rows=[];
    for (const row of payload.tools) {
      if (!row || !/^[a-z0-9:_-]{1,96}$/.test(row.id||"") || seen.has(row.id)) return {available:false,rows:[],message:"Tool readings could not be verified. Ask the network to check them."};
      seen.add(row.id);
      if (!STATES.has(row.access) || !QUAL.has(row.qualification) || !MODE.has(row.source_kind) || !safe(row.name)) return {available:false,rows:[],message:"Tool readings could not be verified. Ask the network to check them."};
      const checked_at=iso(row.checked_at), ttl=row.source_kind==="automatic"?180:900;
      const freshness=age(checked_at,now,ttl);
      const metrics=[], metricSeen=new Set();
      let malformedMetrics=!Array.isArray(row.metrics)||row.metrics.length>20;
      for (const m of Array.isArray(row.metrics)?row.metrics.slice(0,20):[]) {
        if (!m || !TYPES.has(m.type) || !safe(m.label,80)) {malformedMetrics=true;continue;}
        const window_key=m.window_key===undefined?null:m.window_key;
        if (window_key!==null && (typeof window_key!=="string"||!/^[a-z0-9:_-]{1,96}$/.test(window_key))) {malformedMetrics=true;continue;}
        const key=window_key||safe(m.label,80).toLowerCase();
        if (metricSeen.has(key)) {malformedMetrics=true;continue;}
        metricSeen.add(key);
        const at=iso(m.checked_at), reset=iso(m.reset_at);
        const fresh=age(at,now,ttl);
        const valid=typeof m.value==="number"&&Number.isFinite(m.value)&&m.value>=0&&(m.type==="used_percent"?m.value<=Number.MAX_SAFE_INTEGER:Number.isSafeInteger(m.value));
        const state=!valid||fresh==="unknown"||(m.reset_at!=null&&!reset)?"unknown":reset&&Date.parse(reset)<=now?"expired":fresh;
        metrics.push({label:safe(m.label,80),type:m.type,window_key,value:valid?m.value:null,checked_at:at,reset_at:reset,state});
      }
      const plan_end=iso(row.plan_end);
      const expired=plan_end&&Date.parse(plan_end)<=now;
      const malformedPlan=row.plan_end!=null&&!plan_end;
      const quotaProblem=malformedMetrics||metrics.some(m=>m.state!=="fresh"||(m.type==="used_percent"?m.value>=95:m.value===0));
      const external=row.requires_capacity!==false||["suno","claude","chatgpt"].includes(row.provider_key);
      const readiness = row.id.startsWith("claude:")&&/rea/i.test(row.id)?"Not allowed":row.access==="blocked"||row.qualification==="blocked"?"Blocked":row.access!=="connected"?"Needs access check":freshness!=="fresh"?"Needs fresh reading":expired?"Plan ended":malformedPlan?"Needs capacity check":row.qualification==="status_only"?"Status checks only":row.source_kind==="fixture"||row.source_kind==="unknown"||row.qualification!=="qualified"?"Needs testing":external&&(row.paid_overflow_off!==true||metrics.length===0||quotaProblem)?"Needs capacity check":"Qualified for approved tasks";
      rows.push({id:row.id,name:safe(row.name),provider:safe(row.provider,80),group:safe(row.group,80)||"Other tools",best_use:safe(row.best_use,200),next_action:safe(row.next_action,200)||NEXT[readiness],access:row.access,qualification:row.qualification,source_kind:row.source_kind,checked_at,freshness,plan:safe(row.plan,80),plan_end,metrics,readiness,check_url:Object.hasOwn(CHECK_URL,row.provider_key)?CHECK_URL[row.provider_key]:null});
    }
    return {available:true,rows,message:rows.length?"":"No tool readings have been recorded yet."};
  }
  const metricText=m=>m.state==="fresh"?(m.type==="used_percent"?m.value+"% used":m.value.toLocaleString("en-GB")+" remaining"):(m.state==="stale"?"Reading out of date":m.state==="expired"?"Window ended — check again":"Not available");
  const counts=rows=>({total:rows.length,qualified:rows.filter(r=>r.readiness==="Qualified for approved tasks").length,needs:rows.filter(r=>r.readiness!=="Qualified for approved tasks").length});
  const api=Object.freeze({normalize,metricText,counts});
  if (typeof module!=="undefined"&&module.exports) module.exports=api; else root.NetworkToolMonitor=api;
})(typeof window!=="undefined"?window:globalThis);
