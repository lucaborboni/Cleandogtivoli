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
  function tog(on){p.classList.toggle('on',on);ob.setAttribute('aria-expanded',on);if(on&&!m.children.length)say('a',T.hi)}
  ob.onclick=function(){tog(!p.classList.contains('on'))};p.querySelector('header button').onclick=function(){tog(false)};
  p.querySelector('form').onsubmit=function(e){e.preventDefault();var i=p.querySelector('input'),v=i.value.trim();if(!v)return;say('u',v);i.value='';
    var s=v.toLowerCase(),best=null,bn=0;T.q.forEach(function(q){var n=0;q[1].split(' ').forEach(function(k){if(s.indexOf(k)>-1)n++});if(n>bn){bn=n;best=q}});
    if(best){ans(best);wa.href=WA}else{say('a',T.no);wa.href=WA+'?text='+encodeURIComponent(v)}};
})();
