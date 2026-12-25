/* Clean Dog · companies to contact, in the staff app. Italian only.
   The list and the work done on it come from the database with the shift token. Nothing is sent from here. */
(function(){
var BASE='https://www.cleandogtivoli.com', FIRMA='Martina Borboni\nClean Dog Tivoli\n333 948 5988';
var D=[];
var ST=[['todo','Da chiamare'],['called','Chiamato, da richiamare'],['sent','Email inviata'],['follow','Richiamo fatto'],['reply','Ha risposto'],['meet','Incontro fissato'],['pilot','Pilota concordato'],['no','Non interessato'],['bad','Contatto errato']];
var STN={};ST.forEach(function(s){STN[s[0]]=s[1]});
var S={};
var cfg=window.CLEANDOG,sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:false,autoRefreshToken:false}}),token=localStorage.getItem('cd_staff_token')||'';
function gate(msg){document.getElementById('app').hidden=true;document.getElementById('gate').hidden=false;if(msg)document.getElementById('gateMsg').textContent=msg}
function rpc(name,args){return sb.rpc(name,Object.assign({p_token:token},args||{})).then(function(r){if(r.error){if(r.error.message=='SESSION_EXPIRED')gate('Turno scaduto: apri di nuovo il turno nell\'app staff.');throw r.error}return r.data})}
// every change to a company is saved in the app's database, one after the other
var queue=Promise.resolve();
function sv(id){var data=JSON.parse(JSON.stringify(S[id]||{}));queue=queue.then(function(){return rpc('staff_outreach_save',{p_id:id,p_state:data})}).then(function(){document.getElementById('saveErr').hidden=true},function(){document.getElementById('saveErr').hidden=false});return queue}
function g(id){return S[id]||{}}
function st(id){return g(id).s||'todo'}
function today(){return new Date().toISOString().slice(0,10)}
function days(d){return d?Math.floor((Date.now()-new Date(d).getTime())/864e5):0}
function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function near(l){return l[13]<=220}
function place(l){return l[11]+(l[12]?' ('+l[12]+')':'')}
function link(l){return BASE+'/dog-wash-autolavaggio#'+(l[1]=='m'?'scala':l[17]?'u-auto':'u-fuel')}
function who(l){var x=g(l[0]).c;return x?' '+x:''}
function call(l){return 'Buongiorno, sono Martina Borboni di Clean Dog, a Tivoli. Cerco chi si occupa '+(l[1]=='m'?'dello sviluppo della rete o dei servizi sugli impianti':'dell\'impianto')+'.\n\n[Alla persona giusta] Le rubo un minuto. Installiamo postazioni self-service per lavare i cani accanto agli autolavaggi: il cliente paga e fa da sé. '+(near(l)?'Per voi sarebbe a costo zero: la macchina la mettiamo noi e dividiamo gli incassi.':'Si può acquistare, e in alcune zone la mettiamo noi a incassi condivisi.')+(l[1]=='m'?' Pensavo a una prova su una sola sede, per esempio '+l[11]+'.':'')+'\n\nPosso mandarLe una scheda di due pagine via email? A che indirizzo? E il Suo nome, per favore?'}
function A(c){return (/^[AEIOUaeiou]/.test(c)?'ad ':'a ')+c}
function subj(l){return 'Lavaggio cani self-service '+A(l[11])}
function mail(l){
 var dove=l[1]=='m'?'a uno dei vostri impianti; io partirei da '+place(l):l[17]?'al vostro autolavaggio di '+l[11]:'all\'autolavaggio del vostro distributore di '+l[11];
 var off=near(l)?'La installiamo noi, senza costi per voi, e dividiamo gli incassi. Se preferite potete anche acquistarla.':'Potete acquistarla chiavi in mano. In alcune zone la installiamo noi a incassi condivisi: lo valutiamo sulla vostra sede.';
 var pr=l[26]?' In provincia di '+l[26]+' questi lavaggi esistono già'+(l[27]&&l[1]=='s'?', ma '+A(l[11])+' non ne risulta ancora uno.':'.'):'';
 var mu=l[1]=='m'?' Se la prova va bene, si replica sulle altre sedi.':'';
 return 'Buongiorno'+who(l)+',\ngrazie per la telefonata. Come d\'accordo Le mando la scheda in allegato.\n\nIn due righe: una postazione self-service per lavare i cani accanto '+dove+'. Il cliente paga e fa da sé, senza personale. '+off+pr+mu+'\n\nPossiamo sentirci dieci minuti questa settimana?\n\n'+FIRMA+'\n'+link(l)}
function fup(l){return 'Buongiorno'+who(l)+',\nLe riscrivo solo per sapere se ha potuto guardare la scheda sul lavaggio cani. Se preferisce La chiamo io: mi dica giorno e ora.\n\nGrazie,\n'+FIRMA}
function note(l){
 var n=[],m=l[1]=='m';
 n.push(['Chi cercare',m?'Titolare o responsabile sviluppo rete / servizi non-oil'+(l[7]>100?' (rete grande: decide la sede centrale, tempi lunghi).':l[7]>=15?' (rete media: spesso decide la proprietà).':' (piccola rete: parla con il titolare).'):'Titolare o gestore dell\'impianto.']);
 if(m)n.push(['Potenziale',l[7]+' impianti, '+l[8]+' con autolavaggio. Province principali: '+(l[10]||l[9])+'. Ricettività media: '+l[24]+'/100.']);
 n.push([m?'Sede pilota':'Sede',place(l)+(l[28]?', '+l[28]:'')+' · '+l[13]+' km da Tivoli. '+l[15]+'.'+(m&&l[20]?' In alternativa: '+l[20]+'.':'')]);
 if(!m)n.push(['Perché',l[16]+'. Ricettività della provincia: '+l[24]+'/100.']);
 n.push(['Formula',near(l)?'Prima la formula gratis a incassi condivisi, poi l\'acquisto come alternativa.':'Prima l\'acquisto chiavi in mano; gratis solo se decidi di servire la zona.']);
 n.push(['Come aprire',m?'Non vendere una macchina: proponi una prova su una sede con una soglia concordata, e il piano per replicarla.':'Parti da quello che hanno già: piazzale, acqua, corrente e clienti self-service.']);
 n.push(['Canale',l[22]?'Email: '+l[22]+(l[21]?' · Telefono: '+l[21]:''):l[21]?'Telefono: '+l[21]+(m?' (probabile numero di un impianto)':''):l[23]?'Contatti dal sito: '+l[23]:'Da trovare: sito aziendale, scheda Google dell\'impianto o registro imprese.']);
 n.push(['Allegati',(l[17]&&!m)?'Simulazione distributore con autolavaggio.':'Caso inglese nei distributori + simulazione.']);
 return n}
function card(l,rk){
 var id=l[0],x=g(id),s=st(id),m=l[1]=='m';
 var q='https://www.google.com/search?q='+encodeURIComponent(l[2]+' '+(m?'carburanti sede contatti':l[11]+' contatti'));
 var em=x.e||l[22];
 return '<div class="c '+(m?'m':'')+'" data-id="'+esc(id)+'"><div class="h"><span class="r">'+rk+'</span><div class="nm"><b>'+esc(l[2])+'</b><span class="tg">'+(m?'Multi-sede':l[17]?'Autolavaggio':'Distributore')+'</span>'+(l[7]>100?'<span class="tg w">Rete grande</span>':'')+'<div>'+esc(m?l[7]+' impianti · '+l[8]+' con autolavaggio · '+l[9]+' · pilota: '+place(l):place(l)+' · '+l[13]+' km da Tivoli')+'</div></div><span class="st '+s+'">'+STN[s]+'</span><span class="s" title="'+l[4]+(l[5]?' + '+l[5]+' multi-sede':'')+(l[6]?' − '+l[6]+' rete grande':'')+'">'+l[3]+'</span></div>'+
 '<div class="b"><dl>'+note(l).map(function(a){return '<dt>'+a[0]+'</dt><dd>'+esc(a[1])+'</dd>'}).join('')+'</dl>'+
 '<div class="in"><div><label>Stato</label><select data-f="s">'+ST.map(function(o){return '<option value="'+o[0]+'"'+(o[0]==s?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select></div><div><label>Nome della persona</label><input data-f="c" value="'+esc(x.c)+'" placeholder="es. dott. Rossi"></div><div><label>Email trovata</label><input data-f="e" value="'+esc(x.e)+'" placeholder="'+esc(l[22]||'')+'"></div><div><label>Telefono trovato</label><input data-f="t" value="'+esc(x.t)+'" placeholder="'+esc(l[21]||'')+'"></div></div>'+
 '<textarea data-f="n" placeholder="Appunti: cosa ha detto, quando richiamare…">'+esc(x.n)+'</textarea>'+
 '<div class="a"><a href="'+esc(l[14])+'" target="_blank" rel="noopener">Mappa</a><a href="'+esc(q)+'" target="_blank" rel="noopener">Cerca contatto</a><button data-cp="call">Copia traccia telefonata</button><button class="p" data-cp="mail">Copia email</button><button data-cp="fup">Copia richiamo</button>'+(em?'<a data-mail href="#">Apri nella posta</a>':'')+'</div>'+'<div class="a"><span style="font-size:13px;color:#55607a;align-self:center">PDF da allegare:</span>'+((l[17]&&!m)?'':'<a href="../materiali/caso-regno-unito-distributori.pdf" target="_blank">Caso inglese</a>')+'<a href="../materiali/simulazione-distributore-nord-italia.pdf" target="_blank">Simulazione</a></div>'+
 '<details><summary>Traccia della telefonata</summary><pre data-p="call"></pre></details><details><summary>Email dopo la telefonata</summary><pre data-p="mail"></pre></details><details><summary>Richiamo dopo 5 giorni</summary><pre data-p="fup"></pre></details>'+
 (x.d?'<p style="font-size:12.5px;color:#55607a;margin:6px 0 0">Ultimo aggiornamento: '+x.d+'</p>':'')+'</div></div>'}
var BY={};
function fill(c){var l=BY[c.dataset.id];c.querySelector('[data-p=call]').textContent=call(l);c.querySelector('[data-p=mail]').textContent='Oggetto: '+subj(l)+'\n\n'+mail(l);c.querySelector('[data-p=fup]').textContent=fup(l)}
document.addEventListener('click',function(e){
 var h=e.target.closest('.h');if(h){var c=h.parentNode;c.classList.toggle('open');if(c.classList.contains('open'))fill(c);return}
 var b=e.target.closest('[data-cp]');if(b){var c=b.closest('.c'),l=BY[c.dataset.id],k=b.dataset.cp,t=k=='call'?call(l):k=='mail'?mail(l):fup(l);navigator.clipboard.writeText(t);var o=b.textContent;b.textContent='Copiato ✓';setTimeout(function(){b.textContent=o},1400);return}
 var a=e.target.closest('[data-mail]');if(a){e.preventDefault();var c=a.closest('.c'),l=BY[c.dataset.id],x=g(l[0]),s=st(l[0]),body=(s=='sent'||s=='follow')?fup(l):mail(l);location.href='mailto:'+encodeURIComponent(x.e||l[22])+'?subject='+encodeURIComponent(subj(l))+'&body='+encodeURIComponent(body)}
});
document.addEventListener('change',function(e){var f=e.target.dataset&&e.target.dataset.f;if(!f)return;var c=e.target.closest('.c'),id=c.dataset.id;S[id]=S[id]||{};S[id][f]=e.target.value;if(f=='s'){S[id].d=today();var b=c.querySelector('.st');b.className='st '+e.target.value;b.textContent=STN[e.target.value]}sv(id);fill(c);kpi()});
function cnt(){var c={};ST.forEach(function(s){c[s[0]]=0});D.forEach(function(l){c[st(l[0])]++});return c}
function kpi(){var c=cnt(),w=D.length-c.todo;document.getElementById('kp').innerHTML=[['Aziende in lista',D.length],['Lavorate',w],['Email inviate',c.sent+c.follow+c.reply+c.meet+c.pilot],['Risposte',c.reply+c.meet+c.pilot],['Incontri',c.meet+c.pilot],['Piloti',c.pilot]].map(function(k){return '<div><b>'+k[1]+'</b><span>'+k[0]+'</span></div>'}).join('')}
function rOggi(){kpi();var z=+document.getElementById('zone').value,n=+document.getElementById('nday').value;
 var due=D.filter(function(l){var x=g(l[0]);return (x.s=='sent'&&days(x.d)>=5)||(x.s=='called'&&days(x.d)>=1)});
 document.getElementById('due').innerHTML=due.length?due.map(function(l){return card(l,l.rk)}).join(''):'<p style="color:#55607a">Nessun richiamo in scadenza.</p>';
 var t=D.filter(function(l){return st(l[0])=='todo'&&(!z||l[13]<=z)}).slice(0,n);
 document.getElementById('today').innerHTML=t.map(function(l){return card(l,l.rk)}).join('')||'<p>Lista finita.</p>'}
var pg=0,PP=40;
function flt(){var q=document.getElementById('q').value.toLowerCase(),t=ft.value,k=fk.value,r=fr.value,z=+fz.value,s=fs.value,c=fc.value;
 return D.filter(function(l){var has=(l[21]||l[22]||l[23])?'1':'0';return(!t||l[25]==t)&&(!k||l[1]==k)&&(!r||l[9]==r)&&(!z||l[13]<=z)&&(!s||st(l[0])==s)&&(!c||has==c)&&(!q||(l[2]+' '+l[11]+' '+l[12]+' '+l[10]).toLowerCase().indexOf(q)>=0)})}
function rLista(){var f=flt(),np=Math.max(1,Math.ceil(f.length/PP));if(pg>=np)pg=0;document.getElementById('cnt').textContent=f.length+' aziende';document.getElementById('list').innerHTML=f.slice(pg*PP,pg*PP+PP).map(function(l){return card(l,l.rk)}).join('');document.getElementById('pgn').textContent='Pagina '+(pg+1)+' di '+np}
function rAvanz(){var c=cnt(),mx=Math.max.apply(null,ST.map(function(s){return c[s[0]]}))||1;document.getElementById('funnel').innerHTML=ST.map(function(s){return '<div class="bar"><span>'+s[1]+'</span><i style="width:'+Math.round(c[s[0]]/mx*380)+'px"></i><b>'+c[s[0]]+'</b></div>'}).join('');
 document.getElementById('bytier').innerHTML='<table><tr><th>Fascia</th><th>Aziende</th><th>Lavorate</th><th>Risposte</th><th>Piloti</th></tr>'+['A','B','C'].map(function(t){var x=D.filter(function(l){return l[25]==t});var w=x.filter(function(l){return st(l[0])!='todo'}).length,r=x.filter(function(l){return['reply','meet','pilot'].indexOf(st(l[0]))>=0}).length,p=x.filter(function(l){return st(l[0])=='pilot'}).length;return '<tr><td>'+t+'</td><td>'+x.length+'</td><td>'+w+'</td><td>'+r+'</td><td>'+p+'</td></tr>'}).join('')+'</table>'}
var ft=document.getElementById('ft'),fk=document.getElementById('fk'),fr=document.getElementById('fr'),fz=document.getElementById('fz'),fs=document.getElementById('fs'),fc=document.getElementById('fc');
ST.forEach(function(s){fs.innerHTML+='<option value="'+s[0]+'">'+s[1]+'</option>'});
['q','ft','fk','fr','fz','fs','fc'].forEach(function(i){document.getElementById(i).addEventListener('input',function(){pg=0;rLista()})});
document.getElementById('prev').onclick=function(){if(pg>0){pg--;rLista();scrollTo(0,0)}};document.getElementById('next').onclick=function(){pg++;rLista();scrollTo(0,0)};
document.getElementById('nday').onchange=rOggi;document.getElementById('zone').onchange=rOggi;
document.querySelectorAll('nav button').forEach(function(b){b.onclick=function(){document.querySelectorAll('nav button').forEach(function(x){x.classList.toggle('on',x==b)});document.querySelectorAll('.sec').forEach(function(s){s.classList.toggle('on',s.id==b.dataset.t)});({oggi:rOggi,lista:rLista,avanz:rAvanz,metodo:function(){}})[b.dataset.t]()}});
function dl(name,text,type){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:type}));a.download=name;a.click()}
document.getElementById('expcsv').onclick=function(){var q=function(v){return '"'+String(v==null?'':v).replace(/"/g,'""')+'"'};var rows=[['priorita','fascia','azienda','tipo','sede','stato','data','persona','email','telefono','appunti']];D.forEach(function(l){var x=S[l[0]];if(x)rows.push([l.rk,l[25],l[2],l[1]=='m'?'Multi-sede':l[17]?'Autolavaggio':'Distributore',place(l),STN[x.s||'todo'],x.d||'',x.c||'',x.e||l[22]||'',x.t||l[21]||'',x.n||''])});dl('cleandog-contatti-'+today()+'.csv','﻿'+rows.map(function(r){return r.map(q).join(',')}).join('\n'),'text/csv')};
document.getElementById('expjson').onclick=function(){dl('cleandog-copia-'+today()+'.json',JSON.stringify(S),'application/json')};
document.getElementById('impbtn').onclick=function(){document.getElementById('imp').click()};
document.getElementById('imp').onchange=function(e){var f=e.target.files[0];if(!f)return;var r=new FileReader();r.onload=function(){try{var o=JSON.parse(r.result);if(o&&typeof o=='object'&&!Array.isArray(o)){Object.keys(o).forEach(function(k){if(BY[k]&&o[k]&&typeof o[k]=='object'){S[k]=o[k];sv(k)}});rOggi();rAvanz();alert('Copia caricata.')}}catch(x){alert('File non valido.')}};r.readAsText(f)};
if(!token)gate();else rpc('staff_outreach').then(function(r){D=r.leads;S=r.state||{};D.forEach(function(l,i){l.rk=i+1;BY[l[0]]=l});var R={};D.forEach(function(l){R[l[9]]=1});Object.keys(R).sort().forEach(function(r){fr.innerHTML+='<option>'+r+'</option>'});document.getElementById('app').hidden=false;rOggi()}).catch(function(){if(document.getElementById('gate').hidden)gate('Non riesco a caricare i contatti. Controlla la connessione e riprova.')});
})();
