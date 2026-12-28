onmessage=async({data:{mod,file}})=>{ const m=await WebAssembly.compileStreaming(fetch(mod)); const d=new Uint8Array(await(await fetch(file)).arrayBuffer());
 const run=async r=>{ const imp={}; for(const i of WebAssembly.Module.imports(m)) (imp[i.module]??={})[i.name]=()=>0; const e=(await WebAssembly.instantiate(m,imp)).exports; e._initialize?.(); e.__wasm_call_ctors?.();
 const p=(e.blood_alloc?e.blood_alloc(d.length,16):e.malloc(d.length))>>>0; new Uint8Array(e.memory.buffer).set(d,p); const t=performance.now(); const h=e.solve(p,d.length,r,20000); return [performance.now()-t,BigInt.asUintN(64,h)+'']; };
 let best=1e9,h; for(let i=0;i<3;i++){ const [z]=await run(0); const [t,x]=await run(0xffffffff); best=Math.min(best,t-z); h=x; } postMessage([best,h]); };
