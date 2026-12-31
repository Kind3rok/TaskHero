const test = require('node:test');
const assert = require('node:assert/strict');
const {IncomingMessage,ServerResponse} = require('node:http');
const {existsSync} = require('node:fs');
process.env.TASKHERO_DB = ':memory:';
const app = require('./server');

test('TaskHero API and assets', async t => {
  let token;
  async function api(url,body,method=body?'POST':'GET',status=200) {
    // Exercise Express middleware and routes without binding a network port.
    const {code,data}=await new Promise((resolve,reject)=>{
      const req=new IncomingMessage(new (require('node:net').Socket)());
      req.method=method;
      req.url='/api/'+url;
      req.headers.authorization='Bearer '+token;
      if (body) {
        const payload=Buffer.from(JSON.stringify(body));
        req.headers['content-type']='application/json';
        req.headers['content-length']=String(payload.length);
        req.push(payload);
      }
      req.push(null);
      const res=new ServerResponse(req);
      res.json=data=>resolve({code:res.statusCode,data});
      app(req,res,err=>reject(err||new Error('No matching route')));
    });
    assert.equal(code,status,url+' '+(data.error||''));
    return data;
  }
  const credentials={username:'tester',password:'only-in-memory'};
  await t.test('registration and login',async()=>{
    await api('register',credentials);
    token=(await api('login',credentials)).token;
    assert.equal((await api('me')).gold,100);
  });
  const task={name:'Read',type:'todo',difficulty:'hard',dueDate:'2027-01-03'};
  await t.test('edit, complete once and unlock achievement',async()=>{
    const {id}=await api('tasks',task);
    await api('tasks/'+id,{...task,name:'Read a chapter'},'PUT');
    assert.equal((await api('tasks'))[0].name,'Read a chapter');
    for(let i=0;i<2;i++) await api('tasks/'+id+'/complete',{});
    const p=await api('me');
    assert.equal(p.exp,20);
    assert.deepEqual(p.achievements,['first']);
  });
  await t.test('habit target and daily schedule',async()=>{
    const {id}=await api('tasks',{...task,type:'habit',target:2});
    await api('tasks/'+id+'/complete',{});
    assert.equal((await api('me')).exp,20);
    await api('tasks/'+id+'/complete',{});
    const daily=await api('tasks',{...task,type:'daily',days:[]});
    await api('tasks/'+daily.id+'/complete',{});
    assert.equal((await api('me')).level,2);
    await api('tasks/'+daily.id,undefined,'DELETE');
    assert.equal((await api('tasks')).length,2);
  });
  await t.test('avatar files and purchase',async()=>{
    const items=await api('shop');
    for(const i of items.filter(i=>i.image)) {
      assert.ok(existsSync('public/'+i.image));
    }
    await api('shop/buy',{id:2});
    await api('profile',{avatar:items[1].image});
    assert.equal((await api('me')).avatar,items[1].image);
  });
  await t.test('logout and separate accounts',async()=>{
    await api('logout',{});
    await api('me',undefined,'GET',401);
    token=(await api('register',{...credentials,username:'other'})).token;
    assert.deepEqual(await api('tasks'),[]);
  });
  await t.test('demo: week, streak, reward and fresh start',async()=>{
    token=(await api('demo',{})).token;
    const profile=await api('me');
    assert.equal(profile.week.length,7);
    assert.equal(profile.week.at(-1).count,2);
    const habit=(await api('tasks'))[0];
    assert.equal(habit.streak,6);
    await api('tasks/'+habit.id+'/complete',{});
    assert.equal((await api('tasks'))[0].streak,7);
    assert.ok((await api('me')).achievements.includes('week'));
    assert.equal((await api('me')).week.at(-1).count,3);
    await api('shop/buy',{id:16});
    assert.ok((await api('me')).until.exp>Date.now());
    await api('logout',{});
    token=(await api('demo',{})).token;
    assert.equal((await api('me')).week.at(-1).count,2);
  });
});
