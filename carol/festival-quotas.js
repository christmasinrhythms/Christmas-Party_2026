/* Worker for drawing songs that must satisfy several independent quota tables. */
function solveQuotas(groups, quotas, total, minimumMusic) {
  const bounds=[{min:total,max:total},...quotas.map(count=>({min:count,max:count}))];
  const musicIndex=bounds.length;
  if(minimumMusic) bounds.push({min:minimumMusic,max:total});
  const flags=bounds.map((_,index)=>1n<<BigInt(index));
  const all=flags.reduce((sum,flag)=>sum|flag,0n);
  const failed=new Set();
  const domains=groups.map(({fixed,options})=>{
    const choices=new Map();
    options.forEach(({buckets,music},index)=>{
      const mask=buckets.reduce((value,bucket)=>value|flags[bucket+1],1n)|
        (minimumMusic&&music?flags[musicIndex]:0n);
      if(!choices.has(mask)) choices.set(mask,index);
    });
    if(!fixed) choices.set(0n,-1);
    return [...choices].map(([mask,index])=>({mask,index}));
  });

  function search(current) {
    if(current.some(domain=>!domain.length)) return null;
    let branch;
    for(;;){
      const coverage=current.map(domain=>domain.reduce(({possible,forced},{mask})=>({
        possible:possible|mask,forced:forced&mask
      }),{possible:0n,forced:all}));
      let reduced=false;
      branch=null;
      for(let constraint=0;constraint<bounds.length;constraint++){
        const {min,max}=bounds[constraint];
        const flag=flags[constraint];
        let forced=0;
        const optional=[];
        coverage.forEach((domain,index)=>{
          if(domain.forced&flag) forced++;
          else if(domain.possible&flag) optional.push(index);
        });
        const possible=forced+optional.length;
        if(forced>max||possible<min) return null;
        if(!optional.length||forced>=min&&possible<=max) continue;
        if(possible===min||forced===max){
          const include=possible===min;
          for(const index of optional) current[index]=current[index].filter(choice=>Boolean(choice.mask&flag)===include);
          reduced=true;
          break;
        }
        const slack=Math.min(possible-min,max-forced);
        if(!branch||slack<branch.slack){
          const index=optional.reduce((best,index)=>current[index].length<current[best].length?index:best);
          branch={index,flag,slack,include:min-forced>=possible-max};
        }
      }
      if(!reduced) break;
    }

    if(!branch) return current.map(choices=>choices[0].index);
    // Domains with the same masks are interchangeable for feasibility.
    const key=current.map(domain=>domain.map(choice=>choice.mask.toString(36)).sort().join(',')).sort().join(';');
    if(failed.has(key)) return null;
    const {index,flag,include}=branch;
    for(const choice of [include,!include]){
      const next=current.slice();
      next[index]=current[index].filter(option=>Boolean(option.mask&flag)===choice);
      const result=search(next);
      if(result) return result;
    }
    if(failed.size<20000) failed.add(key);
    return null;
  }

  return search(domains);
}

self.onmessage=({data:{groups,quotas,total,minimumMusic}})=>{
  const choices=solveQuotas(groups,quotas,total,minimumMusic);
  if(choices) return self.postMessage({choices});
  const quotaPossible=minimumMusic&&solveQuotas(groups,quotas,total,0);
  self.postMessage({error:quotaPossible?'music':'quota'});
};
