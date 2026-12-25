/* Remembers which campaign a visitor came from (utm_ tags in the link) and writes it into the forms. No cookies. */
(function(){
  var p=new URLSearchParams(location.search),v=[];
  ['utm_source','utm_medium','utm_campaign','utm_content'].forEach(function(k){if(p.get(k))v.push(p.get(k).slice(0,60))});
  var s='';
  try{if(v.length)sessionStorage.setItem('cd-src',v.join(' / '));s=sessionStorage.getItem('cd-src')||''}catch(e){s=v.join(' / ')}
  document.querySelectorAll('input[name=provenienza]').forEach(function(i){i.value=(s?s+' · ':'')+location.pathname});
})();

/* Floating WhatsApp button and a small help chat. Answers are built in: nothing is sent anywhere unless the visitor opens WhatsApp. */
(function(){
  var L=(document.documentElement.lang||'it').slice(0,2),WA='https://wa.me/393339485988',CLUB='https://club.cleandogtivoli.com';
  var P=L=='it'?{w:'/lavaggio-cani-self-service',f:'/dove-siamo',b:'/macchina-lavaggio-cani-self-service'}:{w:'/'+L+'/dog-wash',f:'/'+L+'/find-us',b:'/'+L+'/dog-wash-machine'};
  var T={
  it:{t:'Assistente Clean Dog',hi:'Ciao! Scegli una domanda o scrivila qui sotto.',ph:'Scrivi una domanda…',wa:'Scrivici su WhatsApp',open:'Apri la chat di aiuto',no:'Non ho una risposta pronta. Scrivici su WhatsApp e ti rispondiamo noi.',more:'Vedi la pagina',book:'Prenota ora',
   q:[['Prezzi','prezz cost quanto euro tariff pacchett','Il lavaggio costa €15, €20 o €25 secondo la taglia, tutto incluso: shampoo, asciugamani e asciugatura. Pacchetti da €48 e, con il Club, il 6° lavaggio è gratis.','w'],
      ['Come funziona','funzion come self sala vasca shampoo asciug toelett','È una toelettatura self-service: hai una sala privata con vasca professionale, shampoo naturale e asciugatura. Tu lavi il tuo cane, in circa 30 minuti.','w'],
      ['Orari','orari apert chius domenica sabato quando','Lun–ven 9:00–13:00 e 15:00–19:30. Sabato 9:00–12:00 e 15:00–19:30. Domenica 9:30–12:30 e 15:00–19:00.','f'],
      ['Dove siete','dove indirizz arriv parchegg mappa strada','Siamo in Via Colsereno 51 a Tivoli (RM).','f'],
      ['Prenotare','prenot appuntament riserv posto','Prenoti online in un minuto dal Clean Dog Club, oppure ci scrivi su WhatsApp.','c'],
      ['Per aziende','aziend attivit macchin autolavagg distribut comprar acquist comodato installa','Forniamo la macchina per il lavaggio cani self-service alla tua attività: in acquisto chiavi in mano, oppure gratis a incassi condivisi. Valutiamo ogni sede.','b']]},
  en:{t:'Clean Dog assistant',hi:'Hi! Pick a question or type it below.',ph:'Type a question…',wa:'Message us on WhatsApp',open:'Open the help chat',no:'I don’t have a ready answer. Message us on WhatsApp and we’ll reply ourselves.',more:'See the page',book:'Book now',
   q:[['Prices','price cost how much euro package','A wash costs €15, €20 or €25 depending on size, all included: shampoo, towels and drying. Packages from €48 and, with the Club, the 6th wash is free.','w'],
      ['How it works','how work self room tub shampoo dry groom','It’s a self-service dog wash: a private room with a professional tub, natural shampoo and a dryer. You wash your dog, in about 30 minutes.','w'],
      ['Opening hours','hour open close sunday saturday when','Mon–Fri 9:00–13:00 and 15:00–19:30. Saturday 9:00–12:00 and 15:00–19:30. Sunday 9:30–12:30 and 15:00–19:00.','f'],
      ['Where you are','where address direction parking map','We are at Via Colsereno 51, Tivoli, near Rome.','f'],
      ['Booking','book reserv appointment slot','Book online in a minute through the Clean Dog Club, or message us on WhatsApp.','c'],
      ['For businesses','business machine car wash station buy purchase install','We supply the self-service dog wash machine to your business: purchased turnkey, or placed free with shared takings. We assess every site.','b']]},
  fr:{t:'Assistant Clean Dog',hi:'Bonjour ! Choisissez une question ou écrivez-la ci-dessous.',ph:'Écrivez une question…',wa:'Écrivez-nous sur WhatsApp',open:'Ouvrir le chat d’aide',no:'Je n’ai pas de réponse toute prête. Écrivez-nous sur WhatsApp, nous vous répondrons.',more:'Voir la page',book:'Réserver',
   q:[['Tarifs','prix tarif coût combien euro forfait','Le lavage coûte 15 €, 20 € ou 25 € selon la taille, tout compris : shampooing, serviettes et séchage. Forfaits à partir de 48 € et, avec le Club, le 6e lavage est offert.','w'],
      ['Comment ça marche','comment marche fonction libre salle bac shampo séch toilett','C’est un lavage pour chiens en libre-service : une salle privée avec bac professionnel, shampooing naturel et séchoir. Vous lavez votre chien, en 30 minutes environ.','w'],
      ['Horaires','horaire ouvert ferm dimanche samedi quand','Lun–ven 9h00–13h00 et 15h00–19h30. Samedi 9h00–12h00 et 15h00–19h30. Dimanche 9h30–12h30 et 15h00–19h00.','f'],
      ['Où nous trouver','où adresse venir parking plan carte','Nous sommes Via Colsereno 51 à Tivoli, près de Rome.','f'],
      ['Réserver','réserv rendez créneau','Réservez en ligne en une minute via le Clean Dog Club, ou écrivez-nous sur WhatsApp.','c'],
      ['Professionnels','professionnel entreprise machine station lavage auto achat acheter install','Nous fournissons la machine de lavage pour chiens à votre établissement : à l’achat clé en main, ou gratuitement avec partage des recettes. Nous évaluons chaque site.','b']]},
  es:{t:'Asistente Clean Dog',hi:'¡Hola! Elige una pregunta o escríbela abajo.',ph:'Escribe una pregunta…',wa:'Escríbenos por WhatsApp',open:'Abrir el chat de ayuda',no:'No tengo una respuesta preparada. Escríbenos por WhatsApp y te contestamos nosotros.',more:'Ver la página',book:'Reservar',
   q:[['Precios','precio cuesta cuánto cuanto euro bono tarifa','El lavado cuesta 15 €, 20 € o 25 € según el tamaño, todo incluido: champú, toallas y secado. Bonos desde 48 € y, con el Club, el 6.º lavado es gratis.','w'],
      ['Cómo funciona','cómo como funciona sala bañera champú sec peluquer','Es un autolavado de perros: una sala privada con bañera profesional, champú natural y secador. Tú lavas a tu perro, en unos 30 minutos.','w'],
      ['Horario','horario abiert cerrad domingo sábado cuándo','Lun–vie 9:00–13:00 y 15:00–19:30. Sábado 9:00–12:00 y 15:00–19:30. Domingo 9:30–12:30 y 15:00–19:00.','f'],
      ['Dónde estamos','dónde donde dirección llegar aparc mapa','Estamos en Via Colsereno 51, Tivoli, cerca de Roma.','f'],
      ['Reservar','reserv cita turno','Reserva online en un minuto desde el Clean Dog Club, o escríbenos por WhatsApp.','c'],
      ['Para empresas','empresa negocio máquina lavadero gasolinera compra instal','Suministramos la máquina de lavado de perros a su negocio: en compra llave en mano, o gratis con reparto de la recaudación. Evaluamos cada sede.','b']]},
  de:{t:'Clean Dog Assistent',hi:'Hallo! Wähle eine Frage oder schreib sie unten.',ph:'Frage eingeben…',wa:'Schreib uns auf WhatsApp',open:'Hilfe-Chat öffnen',no:'Dazu habe ich keine fertige Antwort. Schreib uns auf WhatsApp, wir antworten persönlich.',more:'Zur Seite',book:'Jetzt buchen',
   q:[['Preise','preis kost wie viel euro paket','Eine Wäsche kostet je nach Größe 15 €, 20 € oder 25 €, alles inklusive: Shampoo, Handtücher und Föhnen. Pakete ab 48 €, und mit dem Club ist die 6. Wäsche gratis.','w'],
      ['So funktioniert’s','wie funktion self raum wanne shampoo föhn pflege','Es ist eine Self-Service-Hundewäsche: ein eigener Raum mit Profi-Wanne, natürlichem Shampoo und Föhn. Du wäschst deinen Hund, in etwa 30 Minuten.','w'],
      ['Öffnungszeiten','öffnung geöffnet geschlossen sonntag samstag wann uhr','Mo–Fr 9:00–13:00 und 15:00–19:30 Uhr. Samstag 9:00–12:00 und 15:00–19:30 Uhr. Sonntag 9:30–12:30 und 15:00–19:00 Uhr.','f'],
      ['Anfahrt','wo adresse anfahrt park karte','Du findest uns in der Via Colsereno 51 in Tivoli bei Rom.','f'],
      ['Buchen','buch termin reserv','Buche online in einer Minute über den Clean Dog Club oder schreib uns auf WhatsApp.','c'],
      ['Für Firmen','firma betrieb anlage maschine waschanlage tankstelle kauf install','Wir liefern die Self-Service-Hundewaschanlage für Ihren Betrieb: schlüsselfertig zum Kauf oder kostenlos aufgestellt mit geteilten Einnahmen. Wir prüfen jeden Standort.','b']]}
  }[L]||null; if(!T)return;
  var st=document.createElement('style');
  st.textContent='.cdf{position:fixed;right:16px;bottom:18px;z-index:80;display:flex;flex-direction:column;gap:10px;align-items:flex-end;font-family:Nunito,system-ui,sans-serif}'
  +'.cdf a.w,.cdf button.o{width:54px;height:54px;border-radius:50%;border:0;display:grid;place-items:center;cursor:pointer;box-shadow:0 8px 22px rgba(11,21,51,.28);padding:0}'
  +'.cdf a.w{background:#25D366}.cdf button.o{background:#2A3EB1}.cdf svg{width:30px;height:30px;fill:#fff}'
  +'.cdp{position:fixed;right:16px;bottom:150px;z-index:81;width:340px;max-width:calc(100vw - 24px);max-height:min(520px,calc(100vh - 170px));background:#fff;border-radius:20px;box-shadow:0 18px 50px rgba(11,21,51,.3);display:none;flex-direction:column;overflow:hidden;font:400 15px/1.45 Nunito,system-ui,sans-serif;color:#0B1533}'
  +'.cdp.on{display:flex}.cdp header{background:#2A3EB1;color:#fff;padding:12px 14px;font:700 17px Fredoka,sans-serif;display:flex;justify-content:space-between;align-items:center}.cdp header button{background:none;border:0;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:0 4px}'
  +'.cdm{padding:12px;overflow:auto;display:flex;flex-direction:column;gap:8px;flex:1}.cdm p{margin:0;padding:9px 12px;border-radius:14px;max-width:88%}.cdm .a{background:#F4F6FA;align-self:flex-start}.cdm .u{background:#E9EDFB;color:#1B2A85;align-self:flex-end;font-weight:700}.cdm .a a{display:inline-block;margin-top:6px;font-weight:800;color:#2A3EB1;text-decoration:underline}'
  +'.cdq{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px}.cdq button{border:1.5px solid #2A3EB1;background:#fff;color:#2A3EB1;border-radius:999px;padding:6px 11px;font:700 13.5px Nunito,sans-serif;cursor:pointer}'
  +'.cdp form{display:flex;gap:6px;padding:0 12px 10px}.cdp input{flex:1;min-width:0;height:42px;border:1.5px solid #E9ECF2;border-radius:12px;padding:0 12px;font:600 15px Nunito,sans-serif}.cdp form button{width:42px;height:42px;border:0;border-radius:12px;background:#F7931E;color:#3A1F00;font-size:18px;cursor:pointer}'
  +'.cdp a.wa{display:block;margin:0 12px 12px;text-align:center;background:#25D366;color:#fff;font-weight:800;border-radius:12px;padding:10px}'
  +'@media(max-width:920px){.cdf{bottom:92px;right:12px}.cdf a.w,.cdf button.o{width:48px;height:48px}.cdp{right:12px;bottom:210px;max-height:calc(100vh - 230px)}}';
  document.head.appendChild(st);
  var f=document.createElement('div');f.className='cdf';
  f.innerHTML='<button class="o" type="button" aria-label="'+T.open+'" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 5v2h10V8H7zm0 4v2h7v-2H7z"/></svg></button>'
  +'<a class="w" href="'+WA+'" target="_blank" rel="noopener" aria-label="WhatsApp"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.200 8.200 0 0 1-4.200-1.150l-.3-.18-3 .78.8-2.900-.2-.3A8.200 8.200 0 1 1 12 20.200zm4.500-6.100c-.250-.120-1.460-.720-1.690-.800-.230-.080-.390-.120-.560.120-.160.250-.640.800-.780.970-.140.160-.290.180-.530.060-.250-.120-1.040-.380-1.980-1.220-.730-.650-1.230-1.460-1.370-1.700-.140-.250-.020-.380.110-.500.110-.110.250-.290.370-.430.120-.140.160-.250.250-.410.080-.160.040-.310-.020-.430-.060-.120-.560-1.340-.760-1.840-.200-.480-.410-.420-.560-.420h-.480c-.160 0-.430.060-.660.310-.230.250-.860.840-.860 2.050 0 1.210.880 2.380 1 2.540.120.160 1.740 2.650 4.210 3.720.590.250 1.050.410 1.410.520.590.190 1.130.160 1.560.100.480-.070 1.460-.600 1.670-1.170.200-.580.200-1.070.140-1.170-.060-.110-.220-.170-.470-.290z"/></svg></a>';
  var p=document.createElement('div');p.className='cdp';p.setAttribute('role','dialog');p.setAttribute('aria-label',T.t);
  p.innerHTML='<header><span>'+T.t+'</span><button type="button" aria-label="×">×</button></header><div class="cdm" aria-live="polite"></div><div class="cdq"></div><form><input type="text" placeholder="'+T.ph+'" aria-label="'+T.ph+'"><button aria-label="OK">→</button></form><a class="wa" href="'+WA+'" target="_blank" rel="noopener">'+T.wa+'</a>';
  document.body.appendChild(p);document.body.appendChild(f);
  var m=p.querySelector('.cdm'),ob=f.querySelector('.o'),wa=p.querySelector('.wa');
  function say(c,t,k){var e=document.createElement('p');e.className=c;e.textContent=t;if(k){var a=document.createElement('a');a.href=k=='c'?CLUB:P[k];a.textContent=k=='c'?T.book:T.more;e.appendChild(document.createElement('br'));e.appendChild(a)}m.appendChild(e);m.scrollTop=m.scrollHeight}
  function ans(q){say('a',q[2],q[3])}
  T.q.forEach(function(q){var b=document.createElement('button');b.type='button';b.textContent=q[0];b.onclick=function(){say('u',q[0]);ans(q)};p.querySelector('.cdq').appendChild(b)});
  // ---- messages to the shop: saved in the staff app's inbox, answered by a person
  var H={
   it:{chip:'Scrivi a noi',intro:'Lascia nome e telefono e scrivi il messaggio: ti risponde una persona del negozio, qui in chat o al telefono.',offer:'Non ho una risposta pronta. Lascia nome e telefono e premi invia: ti risponde una persona del negozio.',n:'Nome',ph:'Telefono',msg:'Scrivi il messaggio…',sent:'Messaggio inviato. Ti rispondiamo qui appena possibile; se chiudi la pagina ti contattiamo al telefono.',bad:'Scrivi il tuo nome e un numero di telefono.',err:'Non siamo riusciti a inviare. Riprova o scrivici su WhatsApp.',slow:'Troppi messaggi in poco tempo. Riprova tra qualche minuto o scrivici su WhatsApp.',priv:'Usiamo nome e telefono solo per risponderti.',pl:'Privacy',pu:'/privacy'},
   en:{chip:'Write to us',intro:'Leave your name and phone and type your message: a person from the shop replies, here in the chat or by phone.',offer:'I don’t have a ready answer. Leave your name and phone and press send: a person from the shop will reply.',n:'Name',ph:'Phone',msg:'Type your message…',sent:'Message sent. We’ll reply here as soon as we can; if you close the page we’ll contact you by phone.',bad:'Please enter your name and a phone number.',err:'We couldn’t send it. Try again or message us on WhatsApp.',slow:'Too many messages in a short time. Try again in a few minutes or message us on WhatsApp.',priv:'We use your name and phone only to reply to you.',pl:'Privacy',pu:'/en/privacy'},
   fr:{chip:'Nous écrire',intro:'Laissez votre nom et votre téléphone et écrivez votre message : une personne de la boutique vous répond, ici dans le chat ou par téléphone.',offer:'Je n’ai pas de réponse toute prête. Laissez votre nom et votre téléphone puis envoyez : une personne de la boutique vous répondra.',n:'Nom',ph:'Téléphone',msg:'Écrivez votre message…',sent:'Message envoyé. Nous vous répondons ici dès que possible ; si vous fermez la page, nous vous contacterons par téléphone.',bad:'Indiquez votre nom et un numéro de téléphone.',err:'L’envoi a échoué. Réessayez ou écrivez-nous sur WhatsApp.',slow:'Trop de messages en peu de temps. Réessayez dans quelques minutes ou écrivez-nous sur WhatsApp.',priv:'Nous utilisons votre nom et votre téléphone uniquement pour vous répondre.',pl:'Confidentialité',pu:'/fr/privacy'},
   es:{chip:'Escríbenos',intro:'Deja tu nombre y teléfono y escribe el mensaje: te responde una persona de la tienda, aquí en el chat o por teléfono.',offer:'No tengo una respuesta preparada. Deja tu nombre y teléfono y pulsa enviar: te responderá una persona de la tienda.',n:'Nombre',ph:'Teléfono',msg:'Escribe el mensaje…',sent:'Mensaje enviado. Te respondemos aquí en cuanto podamos; si cierras la página te contactamos por teléfono.',bad:'Escribe tu nombre y un número de teléfono.',err:'No hemos podido enviarlo. Inténtalo de nuevo o escríbenos por WhatsApp.',slow:'Demasiados mensajes en poco tiempo. Inténtalo en unos minutos o escríbenos por WhatsApp.',priv:'Usamos tu nombre y teléfono solo para responderte.',pl:'Privacidad',pu:'/es/privacy'},
   de:{chip:'Schreib uns',intro:'Hinterlass Namen und Telefonnummer und schreib deine Nachricht: Eine Person aus dem Laden antwortet dir, hier im Chat oder telefonisch.',offer:'Dazu habe ich keine fertige Antwort. Hinterlass Namen und Telefonnummer und sende die Nachricht: Eine Person aus dem Laden antwortet dir.',n:'Name',ph:'Telefon',msg:'Nachricht schreiben…',sent:'Nachricht gesendet. Wir antworten hier so bald wie möglich; wenn du die Seite schließt, melden wir uns telefonisch.',bad:'Bitte gib deinen Namen und eine Telefonnummer an.',err:'Senden nicht möglich. Versuch es noch einmal oder schreib uns auf WhatsApp.',slow:'Zu viele Nachrichten in kurzer Zeit. Versuch es in ein paar Minuten noch einmal oder schreib uns auf WhatsApp.',priv:'Wir nutzen Namen und Telefonnummer nur, um dir zu antworten.',pl:'Datenschutz',pu:'/de/privacy'}
  }[L];
  var API='https://jilmvzvcrgrkzygfshew.supabase.co/rest/v1/rpc/',KEY='sb_publishable_NkSalk4opup9Qucx-pcS7Q_DGGs1jZw';
  var chat=null,human=false,lastId=0,busy=false,timer=null,started=Date.now(),inp=p.querySelector('form input'),frm=p.querySelector('form');
  try{chat=JSON.parse(localStorage.getItem('cd-chat')||'null')}catch(e){}
  function keep(){try{localStorage.setItem('cd-chat',JSON.stringify(chat))}catch(e){}}
  function call(fn,args){return fetch(API+fn,{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY},body:JSON.stringify(args)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j&&j.message||'ERR');return j})})}
  var cc=document.createElement('div');cc.className='cdc';cc.hidden=true;
  cc.innerHTML='<input type="text" autocomplete="name" placeholder="'+H.n+'" aria-label="'+H.n+'"><input type="tel" autocomplete="tel" placeholder="'+H.ph+'" aria-label="'+H.ph+'"><small>'+H.priv+' <a href="'+H.pu+'">'+H.pl+'</a></small>';
  p.insertBefore(cc,frm);
  st.textContent+='.cdc{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:0 12px 8px}.cdc[hidden]{display:none}.cdc input{height:40px;border:1.5px solid #E9ECF2;border-radius:12px;padding:0 10px;font:600 15px Nunito,sans-serif;min-width:0}.cdc small{grid-column:1/3;color:#5B6478;font-size:12.5px}.cdc small a{text-decoration:underline}.cdm .s{background:#FFE6CC}.cdm .s b{display:block;font-size:12px;color:#6B3A00}.cdf .o.new::after{content:"";position:absolute;top:2px;right:2px;width:14px;height:14px;border-radius:50%;background:#F7931E;border:2px solid #fff}.cdf .o{position:relative}';
  function show(mm){mm.forEach(function(x){if(x.id<=lastId)return;lastId=x.id;if(x.staff){var e=document.createElement('p');e.className='a s';var b=document.createElement('b');b.textContent='Clean Dog'+(x.who?' · '+x.who:'');e.appendChild(b);e.appendChild(document.createTextNode(x.body));m.appendChild(e);if(!p.classList.contains('on'))ob.classList.add('new')}else say('u',x.body)});m.scrollTop=m.scrollHeight}
  function poll(){if(!chat||busy)return;call('site_chat_read',{p_chat:chat.id,p_secret:chat.s,p_after:lastId}).then(show).catch(function(e){if(e.message=='CHAT_NOT_FOUND'){chat=null;try{localStorage.removeItem('cd-chat')}catch(x){}}})}
  function clock(){clearInterval(timer);if(!chat)return;timer=setInterval(function(){if(Date.now()-started>18e5)return clearInterval(timer);poll()},p.classList.contains('on')?7000:30000)}
  function goHuman(text){human=true;cc.hidden=!!chat;inp.placeholder=H.msg;if(text)inp.value=text;p.querySelector('.cdq').style.display='none';(chat?inp:cc.querySelector('input')).focus()}
  var hb=document.createElement('button');hb.type='button';hb.textContent='✉ '+H.chip;hb.style.cssText='background:#2A3EB1;color:#fff';hb.onclick=function(){say('a',H.intro);goHuman('')};p.querySelector('.cdq').appendChild(hb);
  function sendHuman(v){
    var a={p_chat:chat?chat.id:null,p_secret:chat?chat.s:null,p_body:v};
    if(!chat){var nm=cc.querySelectorAll('input')[0].value.trim(),tel=cc.querySelectorAll('input')[1].value.trim();
      if(nm.length<2||tel.replace(/\D/g,'').length<6){say('a',H.bad);return}
      var r=new Uint8Array(24);crypto.getRandomValues(r);a.p_secret=Array.prototype.map.call(r,function(x){return('0'+x.toString(16)).slice(-2)}).join('');
      a.p_name=nm;a.p_phone=tel;a.p_lang=L;a.p_page=location.pathname;try{a.p_source=sessionStorage.getItem('cd-src')||''}catch(e){a.p_source=''}}
    busy=true;inp.disabled=true;
    call('site_chat_send',a).then(function(j){var first=!chat;if(first){chat={id:j.chat,s:a.p_secret};keep();cc.hidden=true}inp.value='';started=Date.now();show([j.message]);if(first)say('a',H.sent);clock()})
    .catch(function(e){say('a',e.message=='SLOW_DOWN'||e.message=='BUSY'?H.slow:e.message=='BAD_CONTACT'?H.bad:H.err)})
    .then(function(){busy=false;inp.disabled=false;inp.focus()});
  }
  function tog(on){p.classList.toggle('on',on);ob.setAttribute('aria-expanded',on);if(on){ob.classList.remove('new');if(!m.children.length){say('a',T.hi);if(chat){goHuman('');poll()}}}clock()}
  ob.onclick=function(){tog(!p.classList.contains('on'))};p.querySelector('header button').onclick=function(){tog(false)};
  frm.onsubmit=function(e){e.preventDefault();var v=inp.value.trim();if(!v||busy)return;
    if(human)return sendHuman(v);
    say('u',v);inp.value='';
    var s=v.toLowerCase(),best=null,bn=0;T.q.forEach(function(q){var n=0;q[1].split(' ').forEach(function(k){if(s.indexOf(k)>-1)n++});if(n>bn){bn=n;best=q}});
    if(best){ans(best);wa.href=WA}else{m.removeChild(m.lastChild);say('a',H.offer);wa.href=WA+'?text='+encodeURIComponent(v);goHuman(v)}};
  if(chat){call('site_chat_read',{p_chat:chat.id,p_secret:chat.s,p_after:0}).then(function(mm){var seen=0;try{seen=+localStorage.getItem('cd-chat-seen')||0}catch(e){}if(mm.some(function(x){return x.staff&&x.id>seen}))ob.classList.add('new')}).catch(function(){});clock()}
  new MutationObserver(function(){if(p.classList.contains('on'))try{localStorage.setItem('cd-chat-seen',lastId)}catch(e){}}).observe(m,{childList:true});
})();
