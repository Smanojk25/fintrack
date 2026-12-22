const icons = {
  Dashboard:"▥","Budget planner":"▤","Transactions":"↔","Savings history":"↗",
  "Annual analysis":"▦","Recommendations":"✦","Savings simulator":"◈",
  "Savings goals":"◎","Emergency fund":"⛨","Reports & settings":"⚙"
};
let dashboardData = null, chartInstances = [], registerMode = false, txCache = [];
if(localStorage.getItem("fintrack-theme")==="dark")document.body.classList.add("dark");
const navItems = Object.keys(icons);

const rupee = n => "₹" + new Intl.NumberFormat("en-IN",{maximumFractionDigits:0}).format(Number(n)||0);
const pct = n => `${Number(n||0).toFixed(1)}%`;
function formatMonth(value){if(!value)return "";const [year,month]=value.split("-");return new Date(Number(year),Number(month)-1,1).toLocaleDateString("en-IN",{month:"short",year:"numeric"})}
function toast(message){const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2400)}
async function api(url,options={}){const r=await fetch(url,{...options,headers:{...options.headers,"Content-Type":"application/json"}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Request failed");return d}
function destroyCharts(){chartInstances.forEach(c=>c.destroy());chartInstances=[]}
function applyTheme(isDark){
  document.body.classList.toggle("dark",isDark);
  localStorage.setItem("fintrack-theme",isDark?"dark":"light");
  if(typeof Chart==="undefined")return;
  const textColor=isDark?"#aab6c5":"#718092";
  const lineColor=isDark?"rgba(157,170,189,.16)":"rgba(148,163,184,.16)";
  const surfaceColor=isDark?"#111c2e":"#ffffff";
  Chart.defaults.color=textColor;
  Chart.defaults.borderColor=lineColor;
  chartInstances.forEach(chart=>{
    chart.stop();
    chart.options.color=textColor;
    if(chart.options.plugins?.legend?.labels)chart.options.plugins.legend.labels.color=textColor;
    Object.values(chart.options.scales||{}).forEach(scale=>{
      if(scale.ticks)scale.ticks.color=textColor;
      if(scale.grid)scale.grid.color=lineColor;
      if(scale.border)scale.border.color=lineColor;
    });
    if(chart.config.type==="doughnut"||chart.config.type==="pie"){
      chart.data.datasets.forEach(dataset=>dataset.borderColor=surfaceColor);
    }
    chart.update("none");
  });
}

document.getElementById("authForm").addEventListener("submit",async e=>{
  e.preventDefault();const error=document.getElementById("authError");
  try{
    if(registerMode){
      await api("/api/auth/register",{method:"POST",body:JSON.stringify({name:document.getElementById("name").value,email:document.getElementById("email").value,password:document.getElementById("password").value})});
    }else{
      await api("/api/auth/login",{method:"POST",body:JSON.stringify({email:document.getElementById("email").value,password:document.getElementById("password").value})});
    }
    await showApp();
  }catch(err){error.textContent=err.message;error.classList.remove("hidden")}
});
document.getElementById("toggleAuth").addEventListener("click",()=>{
  registerMode=!registerMode;
  document.getElementById("nameField").classList.toggle("hidden",!registerMode);
  document.getElementById("authSubmit").textContent=registerMode?"Create account":"Sign in";
  document.getElementById("toggleAuth").textContent=registerMode?"Already have an account? Sign in":"New to FinTrack? Create an account";
});
document.getElementById("logoutBtn").addEventListener("click",async()=>{await api("/api/auth/logout",{method:"POST",body:"{}"});document.getElementById("appView").classList.add("hidden");document.getElementById("authView").classList.remove("hidden")});
document.getElementById("themeToggle").addEventListener("click",()=>applyTheme(!document.body.classList.contains("dark")));
document.getElementById("menuBtn").addEventListener("click",()=>document.querySelector(".sidebar").classList.toggle("open"));
document.getElementById("exportBtn").addEventListener("click",()=>navigate("Transactions"));

async function showApp(){
  document.getElementById("authView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  const now=new Date(),year=now.getFullYear(),currentMonth=now.getMonth()+1;
  const yearPicker=document.getElementById("yearPicker");
  yearPicker.innerHTML=Array.from({length:201},(_,i)=>year+100-i)
    .map(optionYear=>`<option value="${optionYear}">${optionYear}</option>`).join("");
  yearPicker.value=String(year);
  populateMonthPicker(year,currentMonth);
  buildNav();setActive("Dashboard");await renderDashboard();
}
function populateMonthPicker(year,selectedMonth){
  const picker=document.getElementById("monthPicker");
  picker.innerHTML=Array.from({length:12},(_,i)=>{
    const month=i+1,value=`${year}-${String(month).padStart(2,"0")}`;
    const label=new Date(year,month-1,1).toLocaleDateString("en-IN",{month:"short"});
    return `<option value="${value}">${label}</option>`;
  }).join("");
  picker.value=`${year}-${String(selectedMonth).padStart(2,"0")}`;
}
async function checkSession(){
  const d=await api("/api/auth/me");
  if(d.user){await showApp();return}
  await api("/api/auth/guest",{method:"POST",body:"{}"});
  await showApp();
}
function buildNav(){
  const nav=document.getElementById("sidebarNav");nav.innerHTML="";
  const sections=[
    ["WORKSPACE",["Dashboard","Budget planner","Transactions","Savings history"]],
    ["INSIGHTS",["Annual analysis","Recommendations","Savings simulator"]],
    ["GOALS & SETTINGS",["Savings goals","Emergency fund","Reports & settings"]],
  ];
  sections.forEach(([label,names])=>{
    const heading=document.createElement("div");heading.className="nav-heading";heading.textContent=label;nav.appendChild(heading);
    names.forEach(name=>{
    const b=document.createElement("button");b.className="nav-item";b.innerHTML=`${icons[name]} <span>${name==="Salary & Budget"?"Salary & Budget":name}</span>`;
    b.onclick=()=>{setActive(name);document.querySelector(".sidebar").classList.remove("open");navigate(name)};
    nav.appendChild(b);
    });
  });
}
function setActive(name){document.querySelectorAll("#sidebarNav .nav-item").forEach(b=>b.classList.toggle("active",b.textContent.includes(name)))}
async function navigate(name){
  document.getElementById("pageTitle").textContent=name;
  document.getElementById("sectionEyebrow").textContent=name==="Dashboard"?"WORKSPACE":name.toUpperCase();
  destroyCharts();
  if(name==="Dashboard")return renderDashboard();
  if(name==="Budget planner")return renderBudget();
  if(name==="Transactions")return renderTransactions();
  if(name==="Savings history")return renderSavings();
  if(name==="Annual analysis")return renderAnnual(Number(document.getElementById("yearPicker").value));
  if(name==="Recommendations")return renderRecommendations();
  if(name==="Savings simulator")return renderSimulator();
  if(name==="Savings goals")return renderGoals();
  if(name==="Emergency fund")return renderEmergency();
  if(name==="Reports & settings")return renderReports();
}
function refreshSelectedMonth(){
  const active=document.querySelector("#sidebarNav .nav-item.active");
  navigate(active?.querySelector("span")?.textContent.trim()||"Dashboard");
}
document.getElementById("monthPicker").addEventListener("change",refreshSelectedMonth);
document.getElementById("yearPicker").addEventListener("change",()=>{
  const selectedMonth=Number(document.getElementById("monthPicker").value.split("-")[1]);
  populateMonthPicker(Number(document.getElementById("yearPicker").value),selectedMonth);
  refreshSelectedMonth();
});

async function loadDashboard(){
  const month=document.getElementById("monthPicker").value;
  dashboardData=await api("/api/dashboard?month="+month);return dashboardData
}
function card(label,value,detail="",tone=""){return `<div class="card"><div class="card-label">${label}</div><div class="card-value ${tone}">${value}</div><div class="card-detail">${detail}</div></div>`}
function chart(canvas,config){
  Chart.defaults.font.family="Inter, system-ui, sans-serif";
  Chart.defaults.color=document.body.classList.contains("dark")?"#aab6c5":"#718092";
  Chart.defaults.animation.duration=300;
  const c=new Chart(canvas,config);chartInstances.push(c);return c
}

async function renderDashboard(){
  const d=await loadDashboard();
  document.getElementById("content").innerHTML=`
  <div class="page-heading"><h1>Your money, in focus.</h1><p>Here’s your financial overview for ${formatMonth(document.getElementById("monthPicker").value)}.</p><button class="secondary" id="editBudget">Edit monthly budget</button></div>
  <div class="cards">
    ${card("Monthly income",d.hasData?rupee(d.salary):"—",d.hasData?"Take-home salary":"Add salary to get started")}
    ${card("Actual spending",d.hasData?rupee(d.totalActual):"—",d.hasData?`${d.salary?((d.totalActual/d.salary)*100).toFixed(1):0}% of income`:"No expenses recorded")}
    ${card("Net monthly savings",d.hasData?rupee(d.netSavings):"—",d.hasData?`${pct(d.savingsRate)} savings rate`:"No savings recorded", "positive")}
    ${card("Available balance",d.hasData?rupee(d.available):"—",d.hasData?"After spending and deposits":"Set income and budget")}
  </div>
  ${!d.hasData?`<div class="empty-start"><div class="empty-start-icon">₹</div><div><h3>Your financial picture starts here</h3><p>Enter your monthly income to build a budget, then add expenses and savings as you go.</p></div><button class="primary" id="startPlan">Set up my budget</button></div>`:""}
  <div class="grid-2">
    <div class="card"><div class="card-head"><div><h3>Expense Distribution</h3><p>Recommended, planned or actual</p></div><select id="donutMode" style="width:150px"><option value="actual">Actual expenses</option><option value="planned">User planned</option><option value="recommended">Recommended</option></select></div><div class="chart-wrap">${d.hasData?`<canvas id="donutChart"></canvas>`:`<div class="chart-empty">Add income and expenses to see your spending breakdown.</div>`}</div></div>
    <div class="card"><div class="card-head"><div><h3>Financial Health</h3><p>Informational budgeting indicator</p></div></div>${d.hasData?`<div class="health-ring" id="healthRing"><div><strong>${d.healthScore}</strong><span>/100</span></div></div>`:`<div class="chart-empty">Your score will appear after you record financial activity.</div>`}</div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><div><h3>Budget vs Actual</h3><p>Current month comparison</p></div></div><div class="chart-wrap">${d.hasData?`<canvas id="barChart"></canvas>`:`<div class="chart-empty">Your budget comparison will appear here once you set your income.</div>`}</div></div>
    <div class="card"><div class="card-head"><div><h3>Category Status</h3><p>Utilisation of planned budget</p></div></div>${d.categories.map(c=>`<div class="goal"><div class="goal-line"><span><i class="status ${c.status}"></i>${c.category}</span><strong>${pct(c.utilisation)}</strong></div><div class="progress"><div style="width:${Math.min(c.utilisation,100)}%;background:${c.utilisation>100?"var(--red)":c.status==="amber"?"var(--amber)":""}"></div></div></div>`).join("")}</div>
  </div>`;
  const ring=document.getElementById("healthRing");if(ring)ring.style.background=`conic-gradient(var(--green) ${d.healthScore*3.6}deg,#e2e8f0 0deg)`;
  document.getElementById("editBudget").onclick=()=>navigate("Budget planner");
  const startPlan=document.getElementById("startPlan");if(startPlan)startPlan.onclick=()=>navigate("Budget planner");
  if(d.hasData)drawDistribution("actual");
  document.getElementById("donutMode").onchange=e=>{if(dashboardData.hasData)drawDistribution(e.target.value)};
  if(d.hasData)chart(document.getElementById("barChart"),{
    type:"bar",
    data:{
      labels:["Insurance","Rent","Food","Transport","Bills","Entertainment","Travel","Emergency","Savings"],
      datasets:[
        {label:"Recommended",data:d.categories.map(c=>c.recommended),backgroundColor:"rgba(148,163,184,.48)",borderRadius:5,borderSkipped:false,maxBarThickness:22},
        {label:"Planned",data:d.categories.map(c=>c.planned),backgroundColor:"#397f79",borderRadius:5,borderSkipped:false,maxBarThickness:22},
        {label:"Actual",data:d.categories.map(c=>c.actual),backgroundColor:c=>c.raw>d.categories[c.dataIndex].planned?"#d96c57":"#78aaa5",borderRadius:5,borderSkipped:false,maxBarThickness:22}
      ]
    },
    options:{
      maintainAspectRatio:false,
      responsive:true,
      interaction:{mode:"index",intersect:false},
      plugins:{
        legend:{position:"bottom",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:7,padding:16,font:{size:11}}},
        tooltip:{backgroundColor:"#18304a",titleColor:"#fff",bodyColor:"#e7edf2",padding:10,cornerRadius:8,displayColors:true,callbacks:{title:items=>d.categories[items[0].dataIndex].category,label:item=>` ${item.dataset.label}: ${rupee(item.raw)}`}}
      },
      scales:{
        x:{grid:{display:false},border:{display:false},ticks:{font:{size:10},maxRotation:0,minRotation:0}},
        y:{beginAtZero:true,grid:{color:"rgba(148,163,184,.13)"},border:{display:false},ticks:{callback:v=>v>=1000?`₹${(v/1000).toFixed(v%1000?1:0)}k`:rupee(v),font:{size:10},padding:8}}
      }
    }
  });
}
function drawDistribution(mode){
  const d=dashboardData;
  const source=mode==="actual"
    ? Object.fromEntries(Object.entries(d.actual).filter(([name,value])=>value>0&&!["Savings","Emergency Fund"].includes(name)))
    : mode==="planned"?d.planned:d.recommended;
  const labels=Object.keys(source),values=Object.values(source),total=values.reduce((a,b)=>a+b,0);
  if(chartInstances.find(c=>c.canvas.id==="donutChart"))chartInstances.find(c=>c.canvas.id==="donutChart").destroy();
  const compactTotal=total>=100000?`₹${(total/100000).toFixed(1)}L`:total>=1000?`₹${(total/1000).toFixed(1)}k`:rupee(total);
  const centerText={id:"centerText",beforeDraw(chart){const {ctx,width,height}=chart;ctx.save();ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle=getComputedStyle(document.body).getPropertyValue("--text");ctx.font="800 16px Inter";ctx.fillText(compactTotal,width/2,height/2+7);ctx.fillStyle=getComputedStyle(document.body).getPropertyValue("--muted");ctx.font="700 8px Inter";ctx.fillText(mode==="actual"?"TOTAL SPENT":"TOTAL",width/2,height/2-17);ctx.restore()}};
  chart(document.getElementById("donutChart"),{type:"doughnut",plugins:[centerText],data:{labels,datasets:[{data:values,backgroundColor:["#18304a","#397f79","#78aaa5","#b5a58a","#d0b879","#d96c57","#79aeb8","#69b7a6","#7d91aa"],borderWidth:4,borderColor:getComputedStyle(document.body).getPropertyValue("--card"),hoverOffset:8}]},options:{maintainAspectRatio:false,responsive:true,cutout:"68%",rotation:-25,animation:{animateRotate:true,duration:350},plugins:{legend:{position:"right",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:8,padding:14,font:{size:10}}},tooltip:{backgroundColor:"#18304a",padding:11,cornerRadius:10,callbacks:{label:c=>`${c.label}: ${rupee(c.raw)} (${total?((c.raw/total)*100).toFixed(1):0}%`}}}}});
}

async function renderBudget(){
  const d=await loadDashboard();
  document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Budget planner</h3><p>Allocate your income with exact fractional budget slabs.</p></div><button class="secondary" id="resetBudget">Reset plan to recommended</button></div>
  <div class="toolbar"><label style="max-width:240px">Monthly take-home salary (₹)<input id="salaryInput" type="number" min="0" value="${d.salary}"></label><button class="primary" id="saveSalary" style="width:auto;margin:24px 0 0">Apply salary</button></div>
  ${d.totalPlanned>d.salary?`<p class="recommendation" style="border-color:var(--red)"><strong>Warning:</strong> planned allocations exceed income by ${rupee(d.totalPlanned-d.salary)}.</p>`:`<p class="recommendation" style="border-color:var(--green)"><strong>Unallocated:</strong> ${rupee(d.salary-d.totalPlanned)} remains available.</p>`}
  <div class="table-wrap"><table><thead><tr><th>Category</th><th>Exact slab</th><th>Recommended</th><th>Your plan (₹)</th><th>Manual actual (₹)</th><th>Total actual</th><th>Remaining / shortfall</th><th>Status</th></tr></thead><tbody>${d.categories.map(c=>`<tr><td><i class="status ${c.status}"></i>${c.category}</td><td>${c.percentage>=20?"20%":c.percentage>=16.66?"16⅔%":c.percentage>=23.33?"23⅓%":c.percentage>=10?"10%":c.percentage>=8.33?"8⅓%":c.percentage>=5?"5%":"3⅓%"}</td><td>${rupee(c.recommended)}</td><td><input class="plan-input" data-category="${c.category}" type="number" min="0" value="${c.planned.toFixed(2)}" style="width:130px"></td><td><input class="manual-input" data-category="${c.category}" type="number" min="0" value="${c.actual.toFixed(2)}" style="width:130px"></td><td>${rupee(c.actual)}</td><td>${rupee(c.remaining)}</td><td><span class="badge">${c.status==="red"?"Over budget":c.status==="amber"?"Near limit":c.status==="grey"?"No expenses":"Within budget"}</span></td></tr>`).join("")}</tbody></table></div></div>`;
  document.getElementById("saveSalary").onclick=async()=>{await api("/api/salary",{method:"PUT",body:JSON.stringify({month:document.getElementById("monthPicker").value,salary:Number(document.getElementById("salaryInput").value)})});toast("Salary updated");renderBudget()};
  document.getElementById("resetBudget").onclick=async()=>{const d=await loadDashboard();await api("/api/budgets",{method:"PUT",body:JSON.stringify({month:document.getElementById("monthPicker").value,budgets:d.recommended})});toast("Budgets reset");renderBudget()};
  const saveBudgetPlan=async()=>{const budgets={},manualActuals={};document.querySelectorAll(".plan-input").forEach(i=>budgets[i.dataset.category]=Number(i.value));document.querySelectorAll(".manual-input").forEach(i=>manualActuals[i.dataset.category]=Number(i.value));await api("/api/budgets",{method:"PUT",body:JSON.stringify({month:document.getElementById("monthPicker").value,budgets,manualActuals})});toast("Edits saved");renderBudget()};
  document.querySelectorAll(".plan-input").forEach(input=>input.onchange=saveBudgetPlan);
  document.querySelectorAll(".manual-input").forEach(input=>input.onchange=saveBudgetPlan);
}

async function renderTransactions(){
  txCache=await api("/api/transactions");
  const month=document.getElementById("monthPicker").value;
  document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Expense Transactions</h3><p>Add, search and filter recorded spending</p></div><button class="primary" id="addTx" style="width:auto;margin:0">+ Add transaction</button></div>
  <div class="toolbar"><input id="txSearch" placeholder="Search transactions"><select id="txFilter"><option value="">All categories</option>${dashboardData.categories.map(c=>`<option>${c.category}</option>`).join("")}</select></div>
  <div class="table-wrap"><table><thead><tr><th>Title</th><th>Amount</th><th>Category</th><th>Date</th><th>Payment</th><th></th></tr></thead><tbody id="txRows"></tbody></table></div></div>
  <dialog id="txDialog" style="border:0;border-radius:16px;padding:20px;width:min(520px,calc(100% - 30px));box-shadow:0 20px 70px #0004"><form id="txForm"><h3>Add transaction</h3><div class="toolbar" style="display:grid;grid-template-columns:1fr 1fr"><label>Title<input name="title" required></label><label>Amount<input name="amount" type="number" min=".01" step=".01" required></label><label>Category<select name="category">${dashboardData.categories.map(c=>`<option>${c.category}</option>`).join("")}</select></label><label>Date<input name="tx_date" type="date" value="${month}-10" required></label><label>Payment method<select name="payment_method"><option>UPI</option><option>Cash</option><option>Debit Card</option><option>Credit Card</option><option>Bank Transfer</option></select></label><label>Type<select name="type"><option value="essential">Essential</option><option value="discretionary">Discretionary</option></select></label></div><label>Description<textarea name="description"></textarea></label><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button type="button" class="secondary" id="cancelTx">Cancel</button><button class="primary" type="submit" style="width:auto;margin:0">Add transaction</button></div></form></dialog>`;
  const dialog=document.getElementById("txDialog");
  document.getElementById("addTx").onclick=()=>dialog.showModal();document.getElementById("cancelTx").onclick=()=>dialog.close();
  document.getElementById("txForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await api("/api/transactions",{method:"POST",body:JSON.stringify({title:f.get("title"),amount:f.get("amount"),category:f.get("category"),tx_date:f.get("tx_date"),payment_method:f.get("payment_method"),description:f.get("description"),essential:f.get("type")==="essential"})});dialog.close();toast("Transaction added");renderTransactions()};
  function drawRows(){const q=document.getElementById("txSearch").value.toLowerCase(),cat=document.getElementById("txFilter").value;document.getElementById("txRows").innerHTML=txCache.filter(t=>(t.title.toLowerCase().includes(q)||t.category.toLowerCase().includes(q))&&(!cat||t.category===cat)).map(t=>`<tr><td>${t.title}</td><td><strong>${rupee(t.amount)}</strong></td><td>${t.category}</td><td>${t.tx_date}</td><td>${t.payment_method}</td><td><button class="text-button del-tx" data-id="${t.id}" style="color:var(--red)">Delete</button></td></tr>`).join("")||`<tr><td colspan="6" class="empty">No transactions found</td></tr>`;document.querySelectorAll(".del-tx").forEach(b=>b.onclick=async()=>{await api("/api/transactions/"+b.dataset.id,{method:"DELETE",body:"{}"});toast("Transaction deleted");renderTransactions()})}
  document.getElementById("txSearch").oninput=drawRows;document.getElementById("txFilter").onchange=drawRows;drawRows();
}

async function renderBudgetComparison(){
  await loadDashboard();document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Budget Comparison</h3><p>Recommended versus planned and actual</p></div></div><div class="chart-wrap" style="height:420px"><canvas id="comparisonChart"></canvas></div></div>`;
  chart(document.getElementById("comparisonChart"),{type:"bar",data:{labels:dashboardData.categories.map(c=>c.category.replace(" / Other Goals","")),datasets:[{label:"Recommended",data:dashboardData.categories.map(c=>c.recommended),backgroundColor:"rgba(148,163,184,.46)",borderRadius:7,borderSkipped:false},{label:"Planned",data:dashboardData.categories.map(c=>c.planned),backgroundColor:"#397f79",borderRadius:7,borderSkipped:false},{label:"Actual",data:dashboardData.categories.map(c=>c.actual),backgroundColor:dashboardData.categories.map(c=>c.actual>c.planned?"#d96c57":"#78aaa5"),borderRadius:7,borderSkipped:false}]},options:{maintainAspectRatio:false,responsive:true,interaction:{mode:"index",intersect:false},plugins:{legend:{position:"top",align:"end",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:7,padding:16}},tooltip:{backgroundColor:"#18304a",padding:12,cornerRadius:10,callbacks:{title:items=>dashboardData.categories[items[0].dataIndex].category,label:item=>`${item.dataset.label}: ${rupee(item.raw)}`}}},scales:{x:{grid:{display:false},border:{display:false},ticks:{font:{size:11}}},y:{beginAtZero:true,grid:{color:"rgba(148,163,184,.14)"},border:{display:false},ticks:{callback:v=>rupee(v),font:{size:11}}}}}});
}
async function renderSavings(){
  const rows=await api("/api/savings");document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Savings History</h3><p>Monthly and cumulative financial reserves</p></div></div><div class="table-wrap"><table><thead><tr><th>Month</th><th>Salary</th><th>Deposit</th><th>Withdrawal</th><th>Net savings</th><th>Cumulative</th><th>Emergency fund</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.month}</td><td>${rupee(r.salary)}</td><td class="positive">${rupee(r.savingsDeposit)}</td><td>${rupee(r.savingsWithdrawal)}</td><td><strong>${rupee(r.netSavings)}</strong></td><td>${rupee(r.cumulativeSavings)}</td><td>${rupee(r.emergencyDeposit-r.emergencyWithdrawal)}</td></tr>`).join("")}</tbody></table></div></div><div class="card" style="margin-top:18px"><div class="card-head"><h3>Growth</h3></div><div class="chart-wrap"><canvas id="savingsChart"></canvas></div></div>`;
  chart(document.getElementById("savingsChart"),{type:"line",data:{labels:rows.map(r=>r.month),datasets:[{label:"Net monthly savings",data:rows.map(r=>r.netSavings),borderColor:"#397f79",backgroundColor:"rgba(57,127,121,.12)",borderWidth:3,fill:true,tension:.42,pointRadius:3,pointHoverRadius:6,pointBackgroundColor:"#397f79"},{label:"Cumulative savings",data:rows.map(r=>r.cumulativeSavings),borderColor:"#18304a",borderWidth:3,tension:.42,pointRadius:2,pointHoverRadius:5,pointBackgroundColor:"#18304a"}]},options:{maintainAspectRatio:false,responsive:true,interaction:{mode:"index",intersect:false},plugins:{legend:{position:"bottom",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:7}},tooltip:{backgroundColor:"#18304a",padding:12,cornerRadius:10}},scales:{x:{grid:{display:false},border:{display:false}},y:{grid:{color:"rgba(148,163,184,.16)"},border:{display:false},ticks:{callback:v=>rupee(v)}}}}});
}
async function renderAnnual(selectedYear=new Date().getFullYear()){
  const report=await api(`/api/annual?year=${encodeURIComponent(selectedYear)}`);
  const currentYear=new Date().getFullYear();
  const yearOptions=Array.from({length:201},(_,i)=>currentYear+100-i)
    .map(year=>`<option value="${year}" ${year===report.year?"selected":""}>${year}</option>`).join("");
  const header=`<div class="page-heading annual-heading"><div><h1>Annual analysis</h1><p>${report.year} · ${report.recordedMonths} of 12 months with records</p></div><label class="annual-year-control">Report year<select id="annualYear" class="annual-year-select">${yearOptions}</select></label></div>`;
  if(!report.hasData){
    destroyCharts();
    document.getElementById("content").innerHTML=`${header}<div class="empty-start"><div class="empty-start-icon">↗</div><div><h3>No financial records for ${report.year}</h3><p>Choose another year or add income and transactions to build this report.</p></div><button class="primary" id="annualStartBudget">Set up my budget</button></div>`;
    document.getElementById("annualYear").onchange=e=>setAnnualYear(Number(e.target.value));
    document.getElementById("annualStartBudget").onclick=()=>navigate("Budget planner");
    return;
  }
  destroyCharts();
  const projectionCard=report.projection
    ? card("Full-year projection",rupee(report.projection.income),`Estimate from ${report.recordedMonths} recorded months`)
    : card("Average monthly savings",rupee(report.averageSavings),"Across recorded months");
  document.getElementById("content").innerHTML=`
    ${header}
    <div class="annual-note">Actual figures below include recorded data for ${report.year}. ${report.projection?"Projection is an estimate based on recorded-month averages; it is not actual income.":"No full-year projection is shown for past or future years."}</div>
    <div class="cards">
      ${card("Recorded income",rupee(report.income),"Actual recorded income")}
      ${card("Annual expenses",rupee(report.expenses),"Actual recorded spending")}
      ${card("Recommended savings",rupee(report.recommendedSavings),"Calculated from each recorded month's salary")}
      ${card("Actual net savings",rupee(report.actualSavings),"Deposits less withdrawals","positive")}
    </div>
    <div class="cards">
      ${card("Emergency fund net",rupee(report.emergencyNet),"Contributions less withdrawals")}
      ${card("Total withdrawals",rupee(report.withdrawals),"General and emergency reserves")}
      ${card("Annual savings rate",pct(report.savingsRate),"Net savings divided by income")}
      ${projectionCard}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h3>Income & spending by month</h3><p>Recorded monthly totals for ${report.year}</p></div></div><div class="chart-wrap"><canvas id="annualChart"></canvas></div></div>
      <div class="card"><div class="card-head"><div><h3>Annual expense breakdown</h3><p>Actual spending by category</p></div></div><div class="chart-wrap"><canvas id="annualPie"></canvas></div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div><h3>Allocation comparison</h3><p>Annual recommended, planned and actual amounts</p></div></div><div class="chart-wrap"><canvas id="annualBudgetChart"></canvas></div></div>
      <div class="card"><div class="card-head"><div><h3>Savings & reserve growth</h3><p>Monthly net contributions</p></div></div><div class="chart-wrap"><canvas id="annualSavingsChart"></canvas></div></div>
    </div>
    <div class="card"><div class="card-head"><div><h3>Category comparison</h3><p>Recommended allocation vs your plan and recorded amounts</p></div></div><div class="table-wrap"><table><thead><tr><th>Category</th><th>Recommended</th><th>Planned</th><th>Actual</th><th>Actual vs plan</th></tr></thead><tbody>${report.categories.map(c=>`<tr><td>${c.category}</td><td>${rupee(c.recommended)}</td><td>${rupee(c.planned)}</td><td>${rupee(c.actual)}</td><td class="${c.actual>c.planned?'negative':'positive'}">${rupee(c.actual-c.planned)}</td></tr>`).join("")}</tbody></table></div></div>`;

  document.getElementById("annualYear").onchange=e=>setAnnualYear(Number(e.target.value));
  const months=report.monthly;
  const labels=months.map(row=>new Date(Number(row.month.slice(0,4)),Number(row.month.slice(5,7))-1,1).toLocaleDateString("en-IN",{month:"short"}));
  const commonOptions={maintainAspectRatio:false,responsive:true,interaction:{mode:"index",intersect:false},plugins:{legend:{position:"bottom",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:7,padding:14}},tooltip:{backgroundColor:"#18304a",padding:12,cornerRadius:10}},scales:{x:{grid:{display:false},border:{display:false}},y:{beginAtZero:true,grid:{color:"rgba(148,163,184,.16)"},border:{display:false},ticks:{callback:v=>v>=1000?`₹${(v/1000).toFixed(v%1000?1:0)}k`:rupee(v)}}}};
  chart(document.getElementById("annualChart"),{type:"bar",data:{labels,datasets:[{label:"Income",data:months.map(m=>m.income),backgroundColor:"#397f79",borderRadius:5,borderSkipped:false},{label:"Expenses",data:months.map(m=>m.expenses),backgroundColor:"#d96c57",borderRadius:5,borderSkipped:false}]},options:commonOptions});
  const chartColors=["#18304a","#397f79","#78aaa5","#b5a58a","#d0b879","#d96c57","#79aeb8","#69b7a6","#7d91aa"];
  const spendingCategories=report.categories.filter(c=>!["Savings","Emergency Fund"].includes(c.category));
  chart(document.getElementById("annualPie"),{
    type:"doughnut",
    data:{labels:spendingCategories.map(c=>c.category),datasets:[{
      data:spendingCategories.map(c=>c.actual),
      backgroundColor:chartColors,
      borderWidth:4,
      borderColor:getComputedStyle(document.body).getPropertyValue("--card"),
      hoverOffset:7
    }]},
    options:{
      maintainAspectRatio:false,
      responsive:true,
      cutout:"62%",
      plugins:{
        legend:{position:"right",labels:{usePointStyle:true,pointStyle:"circle",boxWidth:8,padding:12,font:{size:10}}},
        tooltip:{backgroundColor:"#18304a",padding:12,cornerRadius:10}
      }
    }
  });
  chart(document.getElementById("annualBudgetChart"),{type:"bar",data:{labels:report.categories.map(c=>c.category.replace(" / Other Goals","")),datasets:[{label:"Recommended",data:report.categories.map(c=>c.recommended),backgroundColor:"rgba(148,163,184,.46)",borderRadius:5},{label:"Planned",data:report.categories.map(c=>c.planned),backgroundColor:"#397f79",borderRadius:5},{label:"Actual",data:report.categories.map(c=>c.actual),backgroundColor:"#78aaa5",borderRadius:5}]},options:commonOptions});
  chart(document.getElementById("annualSavingsChart"),{type:"line",data:{labels,datasets:[{label:"Net savings",data:months.map(m=>m.savings),borderColor:"#397f79",backgroundColor:"rgba(57,127,121,.12)",fill:true,tension:.35,pointRadius:3},{label:"Emergency fund",data:months.map(m=>m.emergency),borderColor:"#18304a",tension:.35,pointRadius:3}]},options:commonOptions});
}
function setAnnualYear(year){
  const yearPicker=document.getElementById("yearPicker");
  yearPicker.value=String(year);
  const selectedMonth=Number(document.getElementById("monthPicker").value.split("-")[1]);
  populateMonthPicker(year,selectedMonth);
  renderAnnual(year);
}
async function renderRecommendations(){
  const rows=await api("/api/recommendations?month="+document.getElementById("monthPicker").value);
  document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Smart Financial Recommendations</h3><p>Based on recorded transactions and allocations</p></div></div>${rows.map(r=>`<div class="recommendation"><h4>${r.title}</h4><p>${r.calculation}</p><p><strong>Supporting action:</strong> ${r.improvement}</p><p><strong>Potential saving:</strong> ${rupee(r.monthly)} monthly · ${rupee(r.annual)} annually</p><span class="badge">${r.priority} priority</span></div>`).join("")}</div>`;
}
async function renderSimulator(){
  await loadDashboard();const d=dashboardData;
  document.getElementById("content").innerHTML=`<div class="grid-2"><div class="card"><div class="card-head"><h3>What-If Savings Simulator</h3></div><div id="simulators">${d.categories.slice(0,7).map(c=>`<div class="goal"><div class="goal-line"><span>${c.category}</span><strong id="${c.category.replaceAll(" ","_")}_val">${rupee(0)}</strong></div><input class="sim-input" data-category="${c.category}" type="range" min="0" max="${Math.max(c.actual,1000)}" value="0"></div>`).join("")}</div></div><div class="card"><div class="card-head"><h3>Projection</h3></div><div id="simResults"></div></div></div>`;
  function calculate(){let reduction=0;document.querySelectorAll(".sim-input").forEach(i=>{reduction+=Number(i.value);document.getElementById(i.dataset.category.replaceAll(" ","_")+"_val").textContent=rupee(i.value)});const revised=d.totalActual-reduction,savings=d.netSavings+reduction,rate=d.salary?(savings/d.salary*100):0;document.getElementById("simResults").innerHTML=`${card("Current monthly expenses",rupee(d.totalActual))}${card("Revised expenses",rupee(Math.max(revised,0)))}${card("Additional monthly savings",rupee(reduction),"No investment return assumed","positive")}${card("Additional annual savings",rupee(reduction*12),"One year potential","positive")}${card("Revised savings rate",pct(rate))}${card("Projected added savings",rupee(reduction*12*5),"5-year no-return projection")}`.replaceAll('class="card"','class="card" style="margin-bottom:10px"')};
  document.querySelectorAll(".sim-input").forEach(i=>i.oninput=calculate);calculate();
}
async function renderGoals(){
  const rows=await api("/api/goals");document.getElementById("content").innerHTML=`<div class="card"><div class="card-head"><div><h3>Financial Goals</h3><p>Track targets without double-counting reserves</p></div><button class="primary" id="newGoal" style="width:auto;margin:0">+ New goal</button></div><div class="grid-3">${rows.map(g=>{const progress=g.target?g.saved/g.target*100:0;return `<div class="card"><div class="card-head"><h3>${g.name}</h3><span class="badge">${Math.min(progress,100).toFixed(0)}%</span></div><div class="health-ring" style="width:120px;height:120px;background:conic-gradient(var(--primary) ${progress*3.6}deg,#e2e8f0 0deg)"><div style="width:92px;height:92px"><strong>${rupee(g.saved)}</strong></div></div><p class="muted" style="text-align:center">of ${rupee(g.target)}</p><p class="card-detail">Remaining: ${rupee(Math.max(g.target-g.saved,0))}</p></div>`}).join("")||`<div class="empty">No goals yet</div>`}</div></div><dialog id="goalDialog" style="border:0;border-radius:16px;padding:20px;width:min(500px,calc(100% - 30px))"><form id="goalForm"><h3>Create financial goal</h3><label>Goal name<input name="name" required></label><div class="toolbar"><label>Target amount<input name="target" type="number" min="1" required></label><label>Current saved<input name="saved" type="number" min="0" value="0"></label></div><div class="toolbar"><label>Target date<input name="target_date" type="date"></label><label>Monthly contribution<input name="monthly_contribution" type="number" min="0" value="0"></label></div><div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="secondary" id="cancelGoal">Cancel</button><button class="primary" type="submit" style="width:auto;margin:0">Create goal</button></div></form></dialog>`;
  const d=document.getElementById("goalDialog");document.getElementById("newGoal").onclick=()=>d.showModal();document.getElementById("cancelGoal").onclick=()=>d.close();document.getElementById("goalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await api("/api/goals",{method:"POST",body:JSON.stringify({name:f.get("name"),target:f.get("target"),saved:f.get("saved"),target_date:f.get("target_date"),monthly_contribution:f.get("monthly_contribution")})});d.close();toast("Goal created");renderGoals()};
}
async function renderEmergency(){
  await loadDashboard();const d=dashboardData;const rent=d.categories.find(c=>c.category==="Rent")?.actual||0;const food=d.categories.find(c=>c.category==="Food")?.actual||0;const bills=d.categories.find(c=>c.category==="Bills")?.actual||0;const essential=rent+food+bills||30000;
  const target=essential*6;const balance=d.emergencyBalance;document.getElementById("content").innerHTML=`<div class="cards">${card("Essential monthly expenses",rupee(essential))}${card("6-month target",rupee(target))}${card("Current balance",rupee(balance))}${card("Remaining",rupee(Math.max(target-balance,0)))}</div><div class="card"><div class="card-head"><div><h3>Emergency Fund Progress</h3><p>Recommended target: 6 months of essential expenses</p></div><span class="badge">${target?Math.min(balance/target*100,100).toFixed(1):0}%</span></div><div class="progress" style="height:14px"><div style="width:${target?Math.min(balance/target*100,100):0}%;background:var(--green)"></div></div><p class="muted" style="margin-top:18px">${(balance/essential||0).toFixed(1)} months of essential expenses covered</p></div>`;
}
async function renderReports(){
  document.getElementById("content").innerHTML=`<div class="page-heading"><h1>Reports & settings</h1><p>Export your data or print reports for your records.</p></div><div class="grid-2"><div class="card"><div class="card-head"><div><h3>Export records</h3><p>Download all months for your workspace</p></div></div><div class="toolbar" style="flex-wrap:wrap"><a class="secondary" style="text-decoration:none" href="/api/export.csv?month=${document.getElementById("monthPicker").value}">Download monthly CSV</a><button class="secondary" id="jsonExport">Download full JSON backup</button><button class="secondary" onclick="window.print()">Print annual report / Save PDF</button></div></div><div class="card"><div class="card-head"><div><h3>Personal data</h3><p>Keep or permanently remove your financial records</p></div></div><div class="toolbar" style="flex-wrap:wrap"><button class="secondary">Retry saving personal records</button><button class="secondary" style="color:var(--red)">Clear personal records</button></div></div></div>`;
  document.getElementById("jsonExport").onclick=()=>window.location="/api/export.json";
  const workspaceButtons=document.querySelectorAll("#content .card:nth-of-child(2) button");
  const clearButton=document.querySelector("#content button[style*='--red']");
  if(clearButton)clearButton.onclick=async()=>{
    if(!window.confirm("Permanently clear all personal financial records?"))return;
    await api("/api/personal-data",{method:"DELETE",body:"{}"});
    toast("Personal records cleared");
  };
  const retryButton=Array.from(document.querySelectorAll("#content button")).find(b=>b.textContent.includes("Retry saving"));
  if(retryButton)retryButton.onclick=()=>toast("Personal records are saved automatically");
}
async function renderSettings(){
  document.getElementById("content").innerHTML=`<div class="card" style="max-width:700px"><div class="card-head"><div><h3>Settings</h3><p>Local account and interface preferences</p></div></div><label>Currency<input value="Indian Rupee (₹)" disabled></label><label style="margin-top:16px">Display theme<select id="settingsTheme"><option>Light</option><option>Dark</option></select></label><button class="secondary" id="clearTheme" style="margin-top:16px">Reset theme</button></div>`;
  document.getElementById("settingsTheme").value=document.body.classList.contains("dark")?"Dark":"Light";
  document.getElementById("settingsTheme").onchange=e=>{
    applyTheme(e.target.value==="Dark");
  };
  document.getElementById("clearTheme").onclick=()=>{
    applyTheme(false);
    document.getElementById("settingsTheme").value="Light";
    toast("Theme reset");
  };
}

checkSession();
