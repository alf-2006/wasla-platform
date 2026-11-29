// Local-only live-found regression: all external requests are mocked or blocked.
import assert from 'node:assert/strict';
import { chromium } from '../../frontend/node_modules/@playwright/test/index.mjs';
import { ALL_ROWS, ADMIN_USER, rpcFixture } from '../../frontend/scripts/ux-mock-fixtures.mjs';
const base = process.env.WASLA_TEST_URL || 'http://127.0.0.1:5180';
if (!['127.0.0.1','localhost'].includes(new URL(base).hostname)) throw new Error('Local server only');
const browser=await chromium.launch({headless:true});
try {
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 const supabaseRef = new URL(process.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co').hostname.split('.')[0] || 'placeholder';
 await context.addInitScript(({ user, storageKey })=>{
  const token=btoa(JSON.stringify({alg:'HS256',typ:'JWT'}))+'.'+btoa(JSON.stringify({sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600}))+'.mock';
  const session=JSON.stringify({access_token:token,refresh_token:'mock-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user});
  localStorage.setItem(storageKey,session);
  localStorage.setItem('sb-placeholder-auth-token',session);
 }, { user: ADMIN_USER, storageKey: `sb-${supabaseRef}-auth-token` });
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin===new URL(base).origin)return route.continue();
  if(!url.hostname.endsWith('.supabase.co'))return route.abort('blockedbyclient');
  const body=route.request().postData()?JSON.parse(route.request().postData()):{};let data=[];
  if(url.pathname.includes('/rpc/'))data=rpcFixture(url.pathname.split('/').pop(),body).data;
  else if(url.pathname.startsWith('/rest/v1/'))data=ALL_ROWS[url.pathname.split('/').pop()]||[];
  else if(url.pathname.startsWith('/auth/v1/user'))data=ADMIN_USER;
  else if(url.pathname.startsWith('/auth/v1/'))data={};else return route.abort('blockedbyclient');
  if((route.request().headers().accept||'').includes('vnd.pgrst.object')&&Array.isArray(data))data=data[0]||null;
  return route.fulfill({contentType:'application/json',body:JSON.stringify(data),headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/admin/dashboard');await page.getByRole('button',{name:'Switch to English',exact:true}).first().waitFor();
 await page.getByRole('button',{name:'Switch to English',exact:true}).first().click();
 await page.getByText('Team members',{exact:true}).first().waitFor({timeout:15000});
 assert.equal(await page.getByText('إجمالي الأعضاء المسجلين',{exact:true}).count(),0);
 await page.getByText('Total registered members',{exact:true}).waitFor();
 await page.getByText('Manage tasks',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'التبديل إلى العربية',exact:true}).first().click();
 await page.getByText('إجمالي الأعضاء المسجلين',{exact:true}).waitFor();
 assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
 assert.deepEqual(errors,[]);
 console.log('PASS: dashboard cards and widget actions change AR/EN without reload (local mocked API only)');
 await context.close();
} finally {await browser.close();}
