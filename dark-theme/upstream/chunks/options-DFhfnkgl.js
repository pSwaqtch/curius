import{r as e}from"./rolldown-runtime-W7wSyTde.js";import{A as t,P as n,i as r,k as i,n as a}from"./src-DPJSEC4B.js";import"./storage-Bz6CdPWv.js";var o=a(),s=e(n()),c=i(),l=({isOn:e,handleToggle:t})=>(0,c.jsxs)(`div`,{style:{},children:[(0,c.jsx)(`input`,{checked:e,onChange:t,className:`react-switch-checkbox`,id:`react-switch-new`,type:`checkbox`}),(0,c.jsx)(`label`,{style:{background:e&&`rgb(35,118,239)`},className:`react-switch-label`,htmlFor:`react-switch-new`,children:(0,c.jsx)(`span`,{className:`react-switch-button`})})]}),u=t.div`
  max-width: 500px;
  margin-top: 20vh;
  margin-left: auto;
  margin-right: auto;
  font-size: 15px;
`,d=({...e})=>{let[t,n]=s.useState(null);return s.useEffect(()=>{chrome.storage.sync.get(`defaultnewtab`,function(e){n(!e.defaultnewtab)})},[]),(0,c.jsxs)(u,{children:[(0,c.jsx)(`h2`,{children:`Options`}),t!==null&&(0,c.jsxs)(`div`,{style:{display:`flex`,alignItems:`center`},children:[(0,c.jsx)(l,{isOn:t,handleToggle:()=>{n(!t),chrome.storage.sync.set({defaultnewtab:t})}}),(0,c.jsx)(`div`,{style:{padding:`0 10px`},children:`Show Curius on New Tab`})]}),(0,c.jsxs)(`div`,{style:{margin:`30px 0`},children:[(0,c.jsx)(`div`,{style:{fontWeight:600},children:`Help! I want to use my other new tab extension`}),(0,c.jsx)(`p`,{style:{margin:`8px 0`},children:`Because of the way Chrome handles extensions, you will need to uninstall and re-install your other extension.`}),(0,c.jsx)(`p`,{style:{margin:`8px 0`},children:`Just re-install your extension to get it back!`})]})]})},f=t.div`
  font-size: 10pt;
  font-weight: 400;
  line-height: 1.3125;
  color: rgb(33, 37, 41);
  text-align: left;
  margin-top: 50px;
`,p=document.getElementById(`app`);if(!p)throw Error(`Missing application root`);(0,o.createRoot)(p).render((0,c.jsx)(r,{children:(0,c.jsx)(f,{children:(0,c.jsx)(d,{})})}));