"use strict";(self.webpackChunk_N_E=self.webpackChunk_N_E||[]).push([[511],{5511:(e,r,t)=>{t.d(r,{hD:()=>n,H:()=>c,Xg:()=>h,wN:()=>a,gJ:()=>u,Lz:()=>l,Yb:()=>d});class n extends Error{constructor(e,r,t,n){super(t),this.name="ApiError",this.status=e,this.code=r,this.details=n}}function a(e){let r,t=`${e.baseUrl.replace(/\/+$/,"")}/api/extern`,a=`bakery-extern-${e.kind}`,o=e.now??Date.now,i=e.refreshSkewMs??3e4,l=e.fetchImpl??((...e)=>globalThis.fetch(...e)),s=new Set,c=!1,d=null;function u(){if(void 0!==e.storage)return e.storage;try{return window.sessionStorage}catch{return null}}function h(){if(c)return;c=!0;let t=function(){if(void 0!==e.registry)return e.registry;try{return window.localStorage}catch{return null}}(),n=u();if(!t||!n)return;let i=`${a}-tab`,l=`bakery-extern-tabs-${e.kind}`,s=()=>{try{let e=JSON.parse(t.getItem(l)??"{}");return e&&"object"==typeof e?e:{}}catch{return{}}},d=e=>{try{let r=s(),n=o();for(let e of Object.keys(r))("number"!=typeof r[e]||n-r[e]>6e3)&&delete r[e];e(r),t.setItem(l,JSON.stringify(r))}catch{}};try{let e=n.getItem(i),t=e?s()[e]:void 0;(!e||"number"==typeof t&&o()-t<6e3)&&(e&&(n.removeItem(a),r=null),e=function(){try{let e=globalThis.crypto;if(e&&"function"==typeof e.randomUUID)return e.randomUUID()}catch{}return`${o().toString(36)}-${Math.random().toString(36).slice(2)}`}(),n.setItem(i,e));let l=e;d(e=>{e[l]=o()});{let e=setInterval(()=>d(e=>{e[l]=o()}),2e3);window.addEventListener("pagehide",()=>{clearInterval(e),d(e=>{delete e[l]})})}}catch{}}function f(){return h(),void 0===r&&(r=function(){try{let e=u()?.getItem(a);if(!e)return null;let r=JSON.parse(e);if("string"==typeof r.refreshToken&&r.refreshToken)return{token:"",refreshToken:r.refreshToken,expiresAt:0}}catch{}return null}()),r}function g(e){h(),r=e;try{e?u()?.setItem(a,JSON.stringify({refreshToken:e.refreshToken})):u()?.removeItem(a)}catch{}s.forEach(e=>e())}function m(e){let r={token:e.token,refreshToken:e.refreshToken,expiresAt:o()+1e3*e.expiresIn};return g(r),r}async function p(e,r,a,o){let i={Accept:"application/json"};void 0!==a&&(i["Content-Type"]="application/json"),o&&(i.Authorization=`Bearer ${o}`);try{return await l(`${t}${r}`,{method:e,headers:i,body:void 0===a?void 0:JSON.stringify(a)})}catch{throw new n(0,"network","Keine Verbindung zum Server. Bitte Internetverbindung pr\xfcfen und erneut versuchen.")}}async function v(e){let r=null;try{r=await e.json()}catch{}let t=r??{};if(!e.ok)throw new n(e.status,"string"==typeof t.error?t.error:"error","string"==typeof t.message?t.message:"Die Anfrage ist fehlgeschlagen.",t);return t}async function b(){let e=f();if(!e)return null;let r=await p("POST","/auth/refresh",{refreshToken:e.refreshToken},null);if(r.ok)return m((await r.json()).data);if(401===r.status||409===r.status)return g(null),null;throw new n(r.status,"refresh_failed","Anmeldung konnte nicht erneuert werden.")}function w(){return d||(d=b().finally(()=>{d=null})),d}async function x(){let e=f();return e?(e.expiresAt-o()<i&&(e=await w()),e?.token??null):null}async function y(e,r,t,a={}){let o=!1!==a.auth,i=o?await x():null;if(o&&!i)throw new n(401,"unauthorized","Bitte melden Sie sich an.");let l=await p(e,r,t,i);if(401===l.status&&o){let a=await w();if(!a)throw new n(401,"unauthorized","Sitzung abgelaufen. Bitte melden Sie sich erneut an.");i=a.token,l=await p(e,r,t,i)}return v(l)}return{request:y,download:async function(e){let r=await x();if(!r)throw new n(401,"unauthorized","Bitte melden Sie sich an.");let t=await p("GET",e,void 0,r);if(401===t.status){let a=await w();if(!a)throw new n(401,"unauthorized","Sitzung abgelaufen. Bitte melden Sie sich erneut an.");r=a.token,t=await p("GET",e,void 0,r)}if(!t.ok)return v(t);let a=t.headers.get("Content-Disposition")??"",o=/filename="?([^";]+)"?/.exec(a);return{blob:await t.blob(),filename:o?.[1]??null}},get:(e,r)=>y("GET",e,void 0,r),post:(e,r,t)=>y("POST",e,r??{},t),put:(e,r)=>y("PUT",e,r??{}),delete:e=>y("DELETE",e),adopt:m,session:f,isLoggedIn:()=>null!==f(),async logout(){let e=f();if(g(null),e)try{await p("POST","/auth/logout",{refreshToken:e.refreshToken},null)}catch{}},subscribe:e=>(s.add(e),()=>s.delete(e))}}let o={color:{highlight:"#d038ba",highlightDark:"#a02e94",highlightLight:"#e666d3",macchiato:"#928168",cream:"#fff3e6",beige:"#e6d8c3",darkBrown:"#5a2e2a",text:"#3b2b28",white:"#ffffff",leafGreen:"#7a9b6b",danger:"#b3261e",warning:"#8a5a00"},font:{heading:"Cinzel, Georgia, 'Times New Roman', serif",body:"Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",sizeBase:"16px",sizeSmall:"0.875rem",sizeLarge:"1.25rem",sizeTitle:"1.75rem"},space:{xs:"0.25rem",sm:"0.5rem",md:"1rem",lg:"1.5rem",xl:"2.5rem"},radius:{sm:"6px",md:"12px",pill:"999px"},layout:{maxWidth:"960px",touchTarget:"44px"}};var i=t(7620);function l(e){if(!("serviceWorker"in navigator))return;let r=e.replace(/\/+$/,"");window.addEventListener("load",()=>{navigator.serviceWorker.register(`${r}/sw.js`,{scope:`${r}/`}).catch(()=>void 0)})}var s=t(4568);function c({title:e,nav:r,children:t}){let n=function(){let[e,r]=(0,i.useState)(!0);return(0,i.useEffect)(()=>{r(navigator.onLine);let e=()=>r(!0),t=()=>r(!1);return window.addEventListener("online",e),window.addEventListener("offline",t),()=>{window.removeEventListener("online",e),window.removeEventListener("offline",t)}},[]),e}();return(0,s.jsxs)("div",{className:"ex-shell",children:[(0,s.jsx)("style",{children:`${function(e=o){let r=e=>e.replace(/[A-Z]/g,e=>`-${e.toLowerCase()}`),t=[];for(let[n,a]of Object.entries(e))for(let[e,o]of Object.entries(a))t.push(`  --${r(n)}-${r(e)}: ${o};`);return`:root {
${t.join("\n")}
}
`}()}
*, *::before, *::after { box-sizing: border-box; }
html { font-size: var(--font-size-base); }
body {
  margin: 0;
  background: var(--color-cream);
  color: var(--color-text);
  font-family: var(--font-body);
  line-height: 1.5;
}
h1, h2, h3 { font-family: var(--font-heading); color: var(--color-dark-brown); margin: 0 0 var(--space-md); }
h1 { font-size: var(--font-size-title); }
a { color: var(--color-highlight-dark); }
.ex-shell { min-height: 100vh; display: flex; flex-direction: column; }
.ex-header {
  background: var(--color-dark-brown); color: var(--color-white);
  padding: var(--space-md); display: flex; align-items: center; gap: var(--space-md); flex-wrap: wrap;
}
.ex-header h1 { color: var(--color-white); font-size: var(--font-size-large); margin: 0; flex: 1; }
.ex-nav { display: flex; gap: var(--space-sm); flex-wrap: wrap; }
.ex-nav a, .ex-nav button { color: var(--color-white); }
.ex-main { width: 100%; max-width: var(--layout-max-width); margin: 0 auto; padding: var(--space-md); flex: 1; }
.ex-card {
  background: var(--color-white); border: 1px solid var(--color-beige);
  border-radius: var(--radius-md); padding: var(--space-md); margin-bottom: var(--space-md);
}
.ex-btn {
  min-height: var(--layout-touch-target); padding: 0 var(--space-md);
  border: 0; border-radius: var(--radius-pill); cursor: pointer;
  background: var(--color-highlight); color: var(--color-white); font: inherit; font-weight: 600;
}
.ex-btn[disabled] { opacity: .5; cursor: not-allowed; }
.ex-btn-secondary { background: var(--color-beige); color: var(--color-dark-brown); }
.ex-link { background: none; border: 0; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; min-height: var(--layout-touch-target); }
.ex-field { display: block; margin-bottom: var(--space-md); }
.ex-field input, .ex-field select, .ex-field textarea {
  display: block; width: 100%; min-height: var(--layout-touch-target);
  padding: var(--space-sm); border: 1px solid var(--color-macchiato);
  border-radius: var(--radius-sm); font: inherit; background: var(--color-white); color: inherit;
}
.ex-banner { padding: var(--space-sm) var(--space-md); text-align: center; background: var(--color-warning); color: var(--color-white); }
.ex-error { color: var(--color-danger); }
.ex-muted { color: var(--color-macchiato); }
.ex-table { width: 100%; border-collapse: collapse; }
.ex-table th, .ex-table td { text-align: left; padding: var(--space-sm); border-bottom: 1px solid var(--color-beige); }
.ex-table-wrap { overflow-x: auto; }
.ex-badge { display: inline-block; padding: 0 var(--space-sm); border-radius: var(--radius-pill); background: var(--color-beige); font-size: var(--font-size-small); }
.ex-badge-ok { background: var(--color-leaf-green); color: var(--color-white); }
.ex-badge-warn { background: var(--color-warning); color: var(--color-white); }
`}),(0,s.jsxs)("header",{className:"ex-header",children:[(0,s.jsx)("h1",{children:e}),r?(0,s.jsx)("nav",{className:"ex-nav",children:r}):null]}),n?null:(0,s.jsx)("div",{className:"ex-banner",role:"status",children:"Sie sind offline. Angezeigte Daten sind m\xf6glicherweise nicht aktuell, \xc4nderungen sind erst mit Verbindung m\xf6glich."}),(0,s.jsx)("main",{className:"ex-main",children:t})]})}function d(e,r){let[t,n]=(0,i.useState)({status:"loading"}),[a,o]=(0,i.useState)(0),l=(0,i.useRef)(0),s=(0,i.useRef)(e);s.current=e,(0,i.useEffect)(()=>{let e=++l.current;n({status:"loading"}),s.current().then(r=>{e===l.current&&n({status:"ready",data:r})},r=>{e===l.current&&n({status:"error",message:u(r),error:r})})},[...r,a]);let c=(0,i.useCallback)(()=>o(e=>e+1),[]);return{...t,reload:c}}function u(e){return e instanceof n?e.message:"Etwas ist schiefgelaufen. Bitte erneut versuchen."}function h(e){let{state:r}=e;return"loading"===r.status?(0,s.jsx)("p",{role:"status",className:"ex-muted",children:"Wird geladen …"}):"error"===r.status?(0,s.jsxs)("div",{role:"alert",className:"ex-card",children:[(0,s.jsx)("p",{className:"ex-error",children:r.message}),(0,s.jsx)("button",{type:"button",className:"ex-btn",onClick:r.reload,children:"Erneut versuchen"})]}):e.isEmpty?.(r.data)?(0,s.jsx)("p",{className:"ex-muted",children:e.empty??"Keine Eintr\xe4ge."}):(0,s.jsx)(s.Fragment,{children:e.children(r.data)})}}}]);