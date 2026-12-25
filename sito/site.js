/* Remembers which campaign a visitor came from (utm_ tags in the link) and writes it into the forms. No cookies. */
(function(){
  var p=new URLSearchParams(location.search),v=[];
  ['utm_source','utm_medium','utm_campaign','utm_content'].forEach(function(k){if(p.get(k))v.push(p.get(k).slice(0,60))});
  var s='';
  try{if(v.length)sessionStorage.setItem('cd-src',v.join(' / '));s=sessionStorage.getItem('cd-src')||''}catch(e){s=v.join(' / ')}
  document.querySelectorAll('input[name=provenienza]').forEach(function(i){i.value=(s?s+' · ':'')+location.pathname});
})();
