// Explicit demo-only guard, loaded before the released app. No external
// navigation, file picker, share, download or network requests leave this demo.
const demoSameOrigin=value=>{try{return new URL(value,location.href).origin===location.origin}catch{return false}};
const demoFetch=window.fetch.bind(window);
window.fetch=(input,init)=>demoSameOrigin(input instanceof Request?input.url:input)?demoFetch(input,init):Promise.reject(new TypeError('External requests are disabled in this demo'));
window.open=()=>null;
document.addEventListener('click',event=>{
 const elem=event.target?.closest?.('a, input[type=file], [data-demo-disabled]');
 if(!elem)return;
 if(elem.matches('input[type=file],[data-demo-disabled]')||elem.hasAttribute('download')||elem.href&&!demoSameOrigin(elem.href)){event.preventDefault();event.stopImmediatePropagation()}
},true);
