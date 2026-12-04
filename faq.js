/* FAQ answers are plain text from Website Config, maintained in the FAP. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  let entries=[],request=0;
  function csv(text){
    const rows=[];let row=[],value='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
      else if(c===','&&!quoted){row.push(value);value='';}
      else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(v=>v.trim()))rows.push(row);row=[];value='';}
      else value+=c;
    }
    if(quoted)throw Error('The FAQ source returned an incomplete answer.');
    row.push(value);if(row.some(v=>v.trim()))rows.push(row);return rows;
  }
  function parse(text){
    const rows=csv(text.replace(/^\uFEFF/,'')),head=rows.shift()||[];
    if(['ID','Order','Category','Question','Answer','Status','Updated'].some((h,i)=>head[i]!==h))throw Error('The FAQ source has an unexpected layout.');
    const seen=new Set();
    return rows.filter(r=>r[5]==='Published'&&r[2]?.trim()&&r[3]?.trim()&&r[4]?.trim()).map((r,i)=>{
      if(!r[0]||seen.has(r[0]))throw Error('The FAQ source has a missing or duplicate question ID.');seen.add(r[0]);
      return {id:r[0],order:Number(r[1])||0,category:r[2].trim(),question:r[3].trim(),answer:r[4].trim(),index:i};
    }).sort((a,b)=>a.order-b.order||a.index-b.index);
  }
  function appendAnswer(target,text){
    text.split(/\n\s*\n/).forEach(paragraph=>{
      const p=document.createElement('p');let start=0;
      for(const m of paragraph.matchAll(/https?:\/\/[^\s<>"']+/g)){
        p.append(document.createTextNode(paragraph.slice(start,m.index)));
        const raw=m[0],url=raw.replace(/[.,;!?]+$/,''),trailing=raw.slice(url.length);
        try{const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol))throw Error();const a=document.createElement('a');a.href=parsed.href;a.textContent=url;a.rel='noopener noreferrer';p.append(a,document.createTextNode(trailing));}catch(_){p.append(document.createTextNode(raw));}
        start=m.index+raw.length;
      }
      p.append(document.createTextNode(paragraph.slice(start)));target.append(p);
    });
  }
  function render(){
    const query=el('faq-search').value.toLowerCase().trim(),list=el('faq-content'),nav=el('faq-sections');list.replaceChildren();nav.replaceChildren();
    const filtered=entries.filter(e=>!query||[e.category,e.question,e.answer].join(' ').toLowerCase().includes(query)),groups=new Map();
    filtered.forEach(e=>{if(!groups.has(e.category))groups.set(e.category,[]);groups.get(e.category).push(e);});
    let n=0;
    groups.forEach((items,category)=>{
      const section=document.createElement('section');section.className='faq-section';section.id='faq-section-'+(++n);const h=document.createElement('h2');h.textContent=category;section.append(h);
      const jump=document.createElement('a');jump.href='#'+section.id;jump.textContent=category;nav.append(jump);
      items.forEach(e=>{const details=document.createElement('details');details.className='faq-question';const summary=document.createElement('summary');summary.textContent=e.question;const answer=document.createElement('div');answer.className='faq-answer';appendAnswer(answer,e.answer);details.append(summary,answer);if(query)details.open=true;section.append(details);});list.append(section);
    });
    el('faq-empty').hidden=!!filtered.length;el('faq-empty').textContent=entries.length?'No questions match. Try a different word, or clear your search.':'Questions and answers will appear here soon.';
    el('faq-count').textContent=query?filtered.length+' matching question'+(filtered.length===1?'':'s'):'';
  }
  async function load(){
    const current=++request;el('faq-status').textContent='Loading questions…';el('faq-retry').hidden=true;
    try{
      const config=await loadConfig(),id=config.faq_sheet,gid=config.faq_gid;
      if(!/^[\w-]{20,}$/.test(id||'')||!/^\d+$/.test(gid||''))throw Error('The FAQ source is not connected.');
      const response=await fetch('https://docs.google.com/spreadsheets/d/'+id+'/export?format=csv&gid='+gid+'&t='+Date.now(),{cache:'no-store'});
      if(!response.ok)throw Error('The FAQ source returned HTTP '+response.status);
      const text=await response.text();if(/^\s*</.test(text))throw Error('The FAQ source is not available.');
      const loaded=parse(text);if(current!==request)return;entries=loaded;el('faq-status').textContent='';el('faq-search').disabled=false;render();
    }catch(error){if(current!==request)return;el('faq-status').textContent='The FAQ could not load. Please try again.';el('faq-retry').hidden=false;console.warn('FAQ:',error.message);}
  }
  el('faq-search').addEventListener('input',render);el('faq-retry').addEventListener('click',()=>location.reload());load();
})();
