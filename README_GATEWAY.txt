RoutePilot 2.3.39 – GITHUB TEST, Gateway
=====================================
Zaklad: 2.3.38. Toto je maly aktualizacny balicek, NIE cely projekt.
Gateway 1.0 bol uz zivo otestovany (60/60 ocakavanych GPS, bez tokenu 401).
Povodny Registry Worker zatial NEVYPINAJ.

1. Dokonci pripadnu aktivnu jazdu, pockaj na Fleet prenos a zalohuj.
2. V existujucom GitHub repozitari planovac-trasy nahraj a nahrad:
   index.html
   registries/gateway-session.js (novy)
   registries/online-registry.js
   i18n/cs.js, de.js, en.js, pl.js, sk.js
   Ostatne subory NEODSTRANUJ. Registries/localities/pl.json zostava,
   rovnako OCR2/model.json, ostatne moduly, Fleet a operacie.
   README a tests netreba zverejnit. Nahraj v jednom commite.
3. Po publikovani otvor RP v Safari/Chrome a obnov stranku. V hlavicke
   musi byt 2.3.39. Nastavenia > Register adries: pripojenie sa overi
   automaticky, ak treba interakciu, zobrazi sa okno Turnstile.
   Nie je tam pole pre kluc. Tlacidlo Otestovat pripojenie je volitelne.
4. Otestuj nove adresy (aby sa nepouzila iba predosla lokalna GPS cache),
   SK CZ AT PL, kombinovanu trasu, jazyk a iPhone. Over aj obnovenie
   po vypnuti internetu a otvorenie novej karty. Existujuca lokalna GPS
   cache sa nemaze, testovaci hlavny kluc sa z tejto karty odstrani.
5. Posli vysledky. Vypnutie stareho priameho pristupu spravime az
   po overeni GitHub aj lokalnej DEV verzie a vsetkych ostatnych klientov.

BEZPECNOST:
- V JS je len verejny Turnstile Site Key. Hlavny REGISTRY_KEY ostava
  na serveri, rovnako TOKEN_SECRET a TURNSTILE_SECRET.
- Docasny bearer v RAM, nie v localStorage, sessionStorage ani URL.
- Automaticke ziskanie pri starte/lookup; obnovenie pred expiraciou
  pri dalsom dopyte. Pri HTTP 401 sa obnovi raz, pri 429 caka 60 sek.
- Managed Turnstile moze vyziadat aktivne potvrdenie, nie registraciu.
- Offline GPS cache ostava, nie je zarucene nove online vyhladavanie.
- Pri zlej sieti/lokalnych obmedzeniach Turnstile sa pripojenie moze
  nepodarit. Gateway nepreukazuje totoznost anonymneho pouzivatela.
- DEV na 127.0.0.1:8765 vyzaduje oddeleny vyvojovy Gateway/Turnstile;
  verejny Gateway lokalne adresy neprijima. Tento ZIP je len GitHub.
- Produkcne licencie a podmienky AT, tvrdy globalny limit a logovanie
  este budeme riesit; zatial testovacia verzia.

TESTY: 5 povodnych GitHub testov + gateway-session-test presli;
40/40 testovacich adries cez skutocny kod Gateway a Registry,
SK/CZ/AT realne lokalne indexy, PL vzorka; Turnstile v regresii mock.
Zivy Safari/PC test noveho klienta este treba vykonat.
