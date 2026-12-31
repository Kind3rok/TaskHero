'use strict';
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const path = require('node:path');
const shop = require('./shop.json');
const app = express();
const db = new DatabaseSync(process.env.TASKHERO_DB || path.join(__dirname, 'local.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY, login TEXT UNIQUE, salt TEXT, hash BLOB, profile TEXT
  );
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER REFERENCES accounts(id), data TEXT
  );
  CREATE INDEX IF NOT EXISTS by_owner ON entries(owner);
`);
const sql = query => db.prepare(query);
const sessions = new Map();
const hour = 3600000;
function day(offset=0) {
  const d=new Date();
  d.setDate(d.getDate()+offset);
  return d.toLocaleDateString('sv-SE');
}
function streak(t) {
  if (t.type!=='habit') return 0;
  const dates=new Set(t.history || []);
  let n=0, start=dates.has(day())?0:1;
  while (dates.has(day(-start-n))) n++;
  return n;
}
function endSession(key) {
  const session=sessions.get(key);
  if(session?.demo) {
    sql('DELETE FROM entries WHERE owner=?').run(session.id);
    sql('DELETE FROM accounts WHERE id=? AND login IS NULL').run(session.id);
  }
  sessions.delete(key);
}
// Clean up orphaned temporary profiles on restart.
db.exec('DELETE FROM entries WHERE owner IN (SELECT id FROM accounts WHERE login IS NULL); DELETE FROM accounts WHERE login IS NULL;');
app.post('/api/demo',(req,res)=>{
  const token=randomBytes(32).toString('hex');
  const profile={demo:true, log:{}, username:'Алекс', gold:460, level:4, exp:98, count:24, earned:360,
    avatar:shop[0].image, inventory:{avatars:[shop[0].image],themes:[],boosts:[]},
    achievements:['first','tough'], until:{},bio:''};
  const id=sql('INSERT INTO accounts(profile) VALUES(?)').run(JSON.stringify(profile)).lastInsertRowid;
  const examples=[
    ['habit','Читать 20 минут','medium',2,1,6],
    ['daily','Повторить английские слова','easy',1,0,3],
    ['todo','Оформить README проекта','hard',1,0,0],
    ['habit','Пройти 8 000 шагов','medium',1,1,4],
    ['daily','Решить задачу по SQL','hard',1,1,2],
    ['todo','Подготовить резюме','medium',1,0,0]
  ];
  for(const [type,name,difficulty,target,counter,n] of examples) {
    const completed=counter>=target;
    const history=Array.from({length:n},(_,i)=>day(-i-1));
    if(completed) history.push(day());
    const task={...taskFields({type,name,difficulty,target,dueDate:type==='todo'?day(1):null}),
      counter,completed,date:day(),history};
    sql('INSERT INTO entries(owner,data) VALUES(?,?)').run(id,JSON.stringify(task));
    for(const date of history) profile.log[date]=(profile.log[date]||0)+1;
  }
  sql('UPDATE accounts SET profile=? WHERE id=?').run(JSON.stringify(profile),id);
  sessions.set(token,{id,demo:true,expires:Date.now()+hour});
  res.json({token});
});
const reject = (res, error, status=400) => res.status(status).json({error});
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({limit:'16kb'}));
app.use('/api', (req,res,next) => {
  res.set('Cache-Control','no-store');
  req.body ??= {};
  next();
});

for (const mode of ['login','register']) {
  app.post('/api/'+mode, async (req,res) => {
    const {username,password} = req.body;
    if (typeof username !== 'string' || !username.trim() || username.length>64 ||
        typeof password !== 'string' || !password || password.length>256)
      return reject(res,'Проверь логин и пароль');
    const login = username.trim();
    let row = sql('SELECT id,salt,hash FROM accounts WHERE login=?').get(login);
    if (mode==='register') {
      const salt = randomBytes(16).toString('hex');
      const hash = await derive(password,salt,64);
      const profile = {username:login, gold:100, level:1, exp:0, bio:'', earned:0, count:0,
        avatar:shop[0].image, theme:null, inventory:{avatars:[shop[0].image],themes:[],boosts:[]},
        until:{}, achievements:[]};
      const result = sql('INSERT OR IGNORE INTO accounts(login,salt,hash,profile) VALUES(?,?,?,?)')
        .run(login,salt,hash,JSON.stringify(profile));
      if (!result.changes) return reject(res,'Логин уже занят');
      row = {id:result.lastInsertRowid};
    } else if (!row || !timingSafeEqual(row.hash,await derive(password,row.salt,64))) {
      return reject(res,'Неверный логин или пароль');
    }
    const token = randomBytes(32).toString('hex');
    sessions.set(token,{id:row.id,expires:Date.now()+24*hour});
    res.json({token,username:login});
  });
}
app.use('/api',(req,res,next) => {
  req.token = req.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  const session = sessions.get(req.token);
  if (!session || session.expires<=Date.now()) return reject(res,'Войди заново',401);
  req.uid = session.id;
  req.profile = JSON.parse(sql('SELECT profile FROM accounts WHERE id=?').get(req.uid).profile);
  req.save = () => sql('UPDATE accounts SET profile=? WHERE id=?').run(JSON.stringify(req.profile),req.uid);
  next();
});
setInterval(() => {
  for (const [key,value] of sessions) if (value.expires<=Date.now()) endSession(key);
},hour).unref();
app.post('/api/logout',(req,res) => { endSession(req.token); res.json({success:true}); });
app.get('/api/me',(req,res) => res.json({...req.profile, today:day(), week:Array.from({length:7},(_,i)=>{
  const date=day(i-6);
  return {date,count:req.profile.log?.[date]||0};
})}));
app.post('/api/profile',(req,res) => {
  const {bio,avatar,theme} = req.body, p = req.profile;
  if (typeof bio==='string') p.bio = bio.slice(0,500);
  if (p.inventory.avatars.includes(avatar)) p.avatar = avatar;
  if (p.inventory.themes.includes(JSON.stringify(theme))) p.theme = theme;
  req.save();
  res.json({success:true});
});

const weekdays = ['sun','mon','tue','wed','thu','fri','sat'];
function unpack(row) {
  const t = {...JSON.parse(row.data),id:row.id};
  if (t.type!=='todo' && t.date!==day()) {
    t.completed = false;
    t.counter = 0;
  }
  t.streak=streak(t);
  return t;
}
app.get('/api/tasks',(req,res) => {
  res.json(sql('SELECT * FROM entries WHERE owner=? ORDER BY id').all(req.uid).map(unpack));
});
function taskFields(body) {
  const {name,type,difficulty,days=[],dueDate=null,target=1} = body;
  if (typeof name!=='string' || !name.trim() || name.length>150 ||
      !['habit','daily','todo'].includes(type) || !['easy','medium','hard'].includes(difficulty) ||
      !Number.isSafeInteger(target) || target<1 || !Array.isArray(days) || !days.every(d=>weekdays.includes(d)) ||
      (dueDate!==null && (typeof dueDate!=='string' || !/^\d{4}-\d\d-\d\d$/.test(dueDate)))) return null;
  const exp = {easy:5,medium:10,hard:20}[difficulty];
  return {name:name.trim(),type,difficulty,days,target,due_date:dueDate,exp,gold:Math.floor(exp/2)};
}
app.post('/api/tasks',(req,res) => {
  const fields = taskFields(req.body);
  if (!fields) return reject(res,'Проверь параметры задачи');
  const data = {...fields,counter:0,completed:false,date:day()};
  const result = sql('INSERT INTO entries(owner,data) VALUES(?,?)').run(req.uid,JSON.stringify(data));
  res.json({id:result.lastInsertRowid});
});
app.use('/api/tasks/:id',(req,res,next) => {
  const row = sql('SELECT * FROM entries WHERE owner=? AND id=?').get(req.uid,req.params.id);
  if (!row) return reject(res,'Задача не найдена',404);
  req.task = unpack(row);
  req.saveTask = () => sql('UPDATE entries SET data=? WHERE id=? AND owner=?')
    .run(JSON.stringify(req.task),row.id,req.uid);
  next();
});
app.put('/api/tasks/:id',(req,res) => {
  const fields = taskFields(req.body);
  if (!fields || fields.type!==req.task.type) return reject(res,'Проверь тип и параметры задачи');
  Object.assign(req.task,fields);
  req.saveTask();
  res.json({success:true});
});
app.delete('/api/tasks/:id',(req,res) => {
  sql('DELETE FROM entries WHERE owner=? AND id=?').run(req.uid,req.task.id);
  res.json({success:true});
});
app.post('/api/tasks/:id/minus',(req,res) => {
  const t = req.task;
  if (t.type==='habit' && !t.completed) {
    t.counter = Math.max(0,t.counter-1);
    req.saveTask();
  }
  res.json({success:true});
});
app.post('/api/tasks/:id/complete',(req,res) => {
  const t=req.task, p=req.profile;
  if (t.completed) return res.json({success:true});
  if (t.type==='daily' && t.days.length && !t.days.includes(weekdays[new Date().getDay()]))
    return reject(res,'На сегодня эта задача не запланирована');
  t.date=day();
  if (t.type==='habit' && ++t.counter<t.target) {
    req.saveTask();
    return res.json({success:true});
  }
  t.completed=true;
  (t.history??=[]).push(day());
  p.log??={};
  p.log[day()]=(p.log[day()]||0)+1;
  const coins=t.gold*(p.until.gold>Date.now()?2:1);
  p.gold+=coins;
  p.earned+=coins;
  p.exp+=t.exp*(p.until.exp>Date.now()?2:1);
  p.count++;
  const threshold=()=>Math.floor(50*1.5**(p.level-1));
  while (p.exp>=threshold()) { p.exp-=threshold(); p.level++; }
  req.hadWeek=p.achievements.includes("week");
  p.achievements=['first','tough','master'].filter((_,i)=>p.count>=[1,10,50][i]);
  if (streak(t)>=7 || req.hadWeek) p.achievements.push('week');
  if (p.earned>=1000) p.achievements.push('rich');
  db.exec('BEGIN');
  try {
    req.saveTask();
    req.save();
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({success:true});
});
function owned(p,item) {
  if (item.category==='boosts') return p.until[item.effect]>Date.now();
  return p.inventory[item.category].includes(item.image || item.colors);
}
app.get('/api/shop',(req,res) => res.json(shop.map(i=>({...i,owned:owned(req.profile,i)}))));
app.post('/api/shop/buy',(req,res) => {
  const p=req.profile, item=shop.find(i=>i.id===req.body.id);
  if (!item || owned(p,item)) return reject(res,'Товар недоступен');
  if (p.gold<item.price) return reject(res,'Недостаточно золота');
  p.gold-=item.price;
  if (item.category==='boosts') p.until[item.effect]=Date.now()+item.duration*hour;
  else p.inventory[item.category].push(item.image || item.colors);
  req.save();
  res.json({success:true});
});
app.use((err,req,res,next) => {
  console.error(err.message);
  reject(res,'Ошибка обработки запроса',err.status || 500);
});
if (require.main===module) app.listen(3012,'127.0.0.1',()=>console.log('TaskHero http://127.0.0.1:3012'));
module.exports=app;
