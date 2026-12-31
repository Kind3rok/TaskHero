'use strict';
const $=id=>document.getElementById(id);
const root=$('root'), modal=$('modal');
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let token=sessionStorage.taskhero, page='today', filter='all', category='avatars', me,tasks,items,timer;
const types={habit:'Привычки',daily:'Ежедневные',todo:'Задачи'};
const titles={habit:'Привычка',daily:'Ежедневное дело',todo:'Задача'};
const days=['sun','mon','tue','wed','thu','fri','sat'];
const short=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const achievements=[
 ['first','Первый шаг','Выполнить первое задание','✦'],
 ['tough','Трудяга','Выполнить 10 заданий','⚒'],
 ['week','В ритме','Семь дней подряд выполнять привычку','♨'],
 ['master','Мастер','Выполнить 50 заданий','♛'],
 ['rich','Казначей','Заработать 1 000 монет','◈']
];
function theme(dark) {
  document.documentElement.classList.toggle('dark',dark);
  $('mode').textContent=dark?'☀':'☾';
  localStorage.dark=dark?'1':'0';
}
theme(localStorage.dark==='1');
$('mode').onclick=()=>theme(localStorage.dark!=='1');
function notify(text){
  clearTimeout(timer);
  $('toast').textContent=text;
  timer=setTimeout(()=>$('toast').textContent='',3200);
}
function report(err){
  if(modal.open) $('issue').textContent=err.message;
  else if($('warning')) $('warning').textContent=err.message;
  else notify(err.message);
}
async function api(url,body,method=body?'POST':'GET'){
  const r=await fetch('/api/'+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(r.status===401){sessionStorage.removeItem('taskhero');location.reload();throw Error('Сессия истекла')}
  const data=await r.json();
  if(!r.ok) throw Error(data.error);
  return data;
}
function login(register=false){
  root.innerHTML=`<div class="login"><section><div><h1>Путь героя</h1><p>Выполняй задания, получай опыт<br>и собирай коллекцию наград.</p></div></section>
  <form id="auth"><h1>${register?'Регистрация':'Вход'}</h1>
  <label>Логин<input name="login" required maxlength="64" autocomplete="username"></label>
  <label>Пароль<input name="pass" type="password" maxlength="256" required autocomplete="${register?'new':'current'}-password"></label>
  <p class="error" id="warning"></p>
  <button class="primary">${register?'Создать аккаунт':'Войти'}</button>
  <button type="button" class="plain" id="switch">${register?'Уже есть аккаунт':'Зарегистрироваться'}</button>
  <button type="button" id="demo">Открыть демо →</button><small>Без регистрации · Примеры заданий на неделю</small></form></div>`;
  $('switch').onclick=()=>login(!register);
  async function enter(url,data){
    try{
      const result=await api(url,data);
      token=sessionStorage.taskhero=result.token;
      await refresh();
    }catch(e){report(e)}
  }
  $('demo').onclick=()=>enter('demo',{});
  $('auth').onsubmit=e=>{
    e.preventDefault();
    const f=new FormData(e.target);
    enter(register?'register':'login',{username:f.get('login'),password:f.get('pass')});
  };
}
$('exit').onclick=async()=>{
  try{await api('logout',{})}catch(e){report(e);return}
  sessionStorage.removeItem('taskhero'); location.reload();
};
async function refresh(){
  [me,tasks,items]=await Promise.all(['me','tasks','shop'].map(url=>api(url)));
  render();
}
function tabs(dict,current,key){
  return Object.entries(dict).map(([id,label])=>`<button class="${current===id?'active':''}" data-${key}="${id}">${label}</button>`).join('');
}
function hero(){
  const max=Math.floor(50*1.5**(me.level-1));
  return `<div class="hero"><img src="${esc(me.avatar)}" alt="Аватар"><article>
  <small>УРОВЕНЬ ${me.level} ${me.demo?' · ДЕМО':''}</small><h1>${esc(me.username)}</h1>
  <div class="track"><div style="width:${100*me.exp/max}%"></div></div>
  <div class="line"><small>${me.exp} / ${max} XP</small><span class="coin">◈ ${me.gold}</span></div></article></div>`;
}
function chart(){
  const max=Math.max(1,...me.week.map(d=>d.count));
  return `<section class="panel"><h2>За 7 дней</h2><small>Выполнено заданий · ${me.week.reduce((n,d)=>n+d.count,0)}</small>
  <div class="chart">${me.week.map(d=>`<div class="bar">${d.count}<div style="height:${Math.max(3,88*d.count/max)}px"></div>${short[new Date(d.date+'T12:00').getDay()]}</div>`).join('')}</div></section>`;
}
function medals(all){
  const list=all?achievements:achievements.filter(a=>me.achievements.includes(a[0])).slice(-2);
  return `<section class="panel"><div class="line"><h2>Достижения</h2><button class="plain" data-page="awards">${me.achievements.length} / 5</button></div>
  ${list.map(([id,name,desc,icon])=>`<div class="row"><span class="medal">${me.achievements.includes(id)?icon:'○'}</span><div><b>${name}</b><br><small>${desc}</small></div></div>`).join('')||'<p>Выполни первое задание, чтобы открыть награду.</p>'}</section>`;
}
function taskRow(t){
  const scheduled=t.type!=='daily'||!t.days.length||t.days.includes(days[new Date(me.today+'T12:00').getDay()]);
  const detail=t.type==='habit'?` · ${t.counter}/${t.target} · Серия: ${t.streak} дн.`:
    t.type==='daily'?' · '+(t.days.map(d=>short[days.indexOf(d)]).join(' ')||'Каждый день'):
    t.due_date?' · До '+t.due_date.split('-').reverse().join('.'):'';
  return `<div class="row ${t.completed?'done':''}">
    <button class="check" title="Выполнить" aria-label="Выполнить" data-complete="${t.id}" ${t.completed||!scheduled?'disabled':''}>${t.completed?'✓':t.type==='habit'?'+':''}</button>
    <button class="edit grow" data-edit="${t.id}"><b>${esc(t.name)}</b><small>${titles[t.type]}${esc(detail)}</small></button>
    ${t.type==='habit'&&t.counter&&!t.completed?`<button class="check" data-minus="${t.id}">−</button>`:''}
    <span class="tag">${!scheduled?'По графику':'+'+t.exp*(me.until.exp>Date.now()?2:1)+' XP'}</span></div>`;
}
function board(){
  const list=tasks.filter(t=>filter==='all'||filter===t.type).sort((a,b)=>Number(a.completed)-Number(b.completed));
  return `<div class="grid"><section class="panel"><div class="line"><div><h2>Мои задания</h2><small>Выполнено · ${list.filter(t=>t.completed).length} из ${list.length}</small></div>
  <button class="primary" data-edit="0">＋ Добавить</button></div>
  <div class="tabs">${tabs({all:'Все',...types},filter,'filter')}</div>
  ${list.map(taskRow).join('')||'<p class="row">Пока пусто. Добавь первое задание.</p>'}</section>
  <aside>${chart()}${medals(false)}</aside></div>`;
}
function storeView(){
  return `<div class="tabs">${tabs({avatars:'Аватары',themes:'Темы',boosts:'Усиления'},category,'category')}</div><div class="cards">${items.filter(i=>i.category===category).map(i=>{
    const active=(i.image&&me.avatar===i.image)||(i.colors&&JSON.stringify(me.theme)===i.colors);
    return `<article class="panel">${i.image?`<img alt="" src="${i.image}">`:i.colors?`<div class="swatch" style="background:linear-gradient(135deg,${Object.values(JSON.parse(i.colors)).join(',')})"></div>`:'<div class="medal">⚡</div>'}
    <h3>${esc(i.name)}</h3><small>${i.description||'Коллекция героя'}</small>
    <button data-item="${i.id}" ${active||i.owned&&i.effect?'disabled':''}>${active?'Выбрано':i.owned?i.effect?'Активно':'Применить':'Купить · ◈ '+i.price}</button></article>`;
  }).join('')}</div>`;
}
function render(){
  document.documentElement.style.setProperty('--accent',me.theme?.primary||'#7050de');
  $('nav').innerHTML=tabs({today:'Задания',shop:'Магазин',awards:'Достижения',profile:'Профиль'},page,'page');
  $('exit').hidden=false;
  root.innerHTML=hero()+(page==='today'?board():page==='shop'?storeView():page==='awards'?`<div class="grid">${medals(true)}${chart()}</div>`:
  `<div class="grid"><section class="panel stack"><h2>Профиль</h2><label>О себе<textarea id="bio" maxlength="500">${esc(me.bio)}</textarea></label><button data-save="bio">Сохранить</button>
  <button data-page="shop">Открыть коллекцию в магазине</button><small>${me.demo?'Демопрофиль удаляется при выходе. Сессия длится один час.':'Локальный профиль'}</small></section>${chart()}</div>`);
}
function editor(id){
  const t=tasks.find(t=>t.id===id)||{type:filter==='all'?'todo':filter,difficulty:'medium'};
  const options=(dict,value)=>Object.entries(dict).map(([v,n])=>`<option value="${v}" ${v===value?'selected':''}>${n}</option>`).join('');
  modal.innerHTML=`<form id="form"><div class="line"><h2>${id?'Изменить задание':'Новое задание'}</h2><button type="button" id="close">×</button></div>
  <label>Название<input name="title" value="${esc(t.name)}" required maxlength="150" autofocus></label>
  <label>Тип<select id="type" ${id?'disabled':''}>${options(titles,t.type)}</select></label>
  <label>Сложность<select id="difficulty">${options({easy:'Легко · 5 XP',medium:'Средне · 10 XP',hard:'Сложно · 20 XP'},t.difficulty)}</select></label>
  <label id="habit">Цель на день<input id="target" type="number" value="${t.target||1}" min="1"></label>
  <div id="daily">Дни недели · пусто для всех дней<div class="chips">${[1,2,3,4,5,6,0].map(i=>`<label><input type="checkbox" name="days" value="${days[i]}" ${t.days?.includes(days[i])?'checked':''}>${short[i]}</label>`).join('')}</div></div>
  <label id="todo">Срок<input id="due" type="date" value="${esc(t.due_date)}"></label>
  <div class="error" id="issue"></div><button class="primary">Сохранить</button>${id?'<button type="button" class="plain" id="remove">Удалить</button>':''}</form>`;
  $('close').onclick=()=>modal.close();
  $('type').onchange=()=>{
    for(const key of Object.keys(types)) $(key).hidden=key!==$('type').value;
    $('target').disabled=$('habit').hidden;
  };
  $('type').onchange();
  if(id) $('remove').onclick=async()=>{
    if(!confirm('Удалить задание?'))return;
    try{await api('tasks/'+id,undefined,'DELETE');modal.close();await refresh()}catch(e){report(e)}
  };
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const data=new FormData(e.target), type=$('type').value;
    try{
      await api(id?'tasks/'+id:'tasks',{type,name:data.get('title'),difficulty:$('difficulty').value,
        days:type==='daily'?data.getAll('days'):[],target:type==='habit'?Number($('target').value):1,
        dueDate:type==='todo'?$('due').value||null:null},id?'PUT':'POST');
      modal.close();
      if(filter!=='all')filter=type;
      await refresh();
    }catch(err){report(err)}
  };
  modal.showModal();
}
document.addEventListener('click',async e=>{
  const button=e.target.closest('button');
  if(!button||button.disabled)return;
  const d=button.dataset;
  if(d.page){page=d.page;render();return}
  if(d.filter){filter=d.filter;render();return}
  if(d.category){category=d.category;render();return}
  if(d.edit){editor(Number(d.edit));return}
  if(!d.complete&&!d.minus&&!d.save&&!d.item)return;
  button.disabled=true;
  try{
    if(d.complete||d.minus)await api('tasks/'+(d.complete||d.minus)+(d.minus?'/minus':'/complete'),{});
    if(d.save)await api('profile',{bio:$('bio').value});
    if(d.item){
      const i=items.find(i=>i.id===Number(d.item));
      if(!i.owned)await api('shop/buy',{id:i.id});
      if(!i.effect) await api('profile',i.image?{avatar:i.image}:{theme:JSON.parse(i.colors)});
    }
    const before=me.gold;
    await refresh();
    if(d.complete&&me.gold>before)notify('Задание выполнено · +'+(me.gold-before)+' монет');
    if(d.save||d.item)notify('Готово');
  }catch(err){button.disabled=false;report(err)}
});
if(token)refresh().catch(report);else login();
setInterval(()=>{
  if(me&&!modal.open&&page==='today')refresh().catch(report);
},60000);

