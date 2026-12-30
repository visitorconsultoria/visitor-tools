/*
 * Faturamento Visitor — rotina de faturamento mensal.
 *
 * Porte do painel "Faturamento Visitor": mesmas telas, cálculos, textos e travas.
 * O que muda é só o entorno: os dados vêm da API do Visitor Tools (opcoes.api), as bibliotecas
 * de PDF e planilha são carregadas sob demanda (opcoes.libs) e a tela vive dentro de um Shadow DOM (root).
 */
import { TEMPLATE } from './template.mjs'

export const VIEWS = ["historico","editor","faturar","repasses","fechamentos","clientes","modelos"];

export function montarFaturamento(root, opcoes){
const { api, logo:LOGO_DARK, folhaCss, libs, salvarArquivo, aoMudarTela, usuario="" } = opcoes;
const DRAFT_KEY = "visitor-fat-draft:"+usuario;
const tela = document.createElement("div");
tela.innerHTML = TEMPLATE;
root.appendChild(tela);
let encerrado=false, draftTimer=null, imp=null; // imp: planilha de O.S. em importação {header, rows, map, sel}

const EMISSOR = {
  nome:"VISITOR CONSULTORIA LTDA.",
  endereco:"Rua Catharina Agostini, 299 – Flamboyant – Araras – SP – CEP 13609-500",
  tel:"11 98247-2830", email:"visitor@visitorconsultoria.com", site:"https://www.visitorconsultoria.com"
};

/* ---------- Modelos de relatório (um por formato de cliente) ---------- */
const OBS_HORAS = "* O Período Mínimo para consultoria presencial é de 08h00 por solicitação. (Taxa Hora {taxa})\n** O Período Mínimo para consultoria remota é de 02h00 por solicitação. (Taxa Hora {taxa})\n\nOutras observações:\nFaturamento: Mensal – com vencimento até o dia 10 do mês seguinte.\nForma de Pagamento: Crédito em Conta do Favorecido – CNPJ Emitente.\n\nAcesso ao histórico de Atendimento:\n🔒 Área do Cliente: https://visitorconsultoria.tomticket.com/helpdesk\n🎓 Base de Conhecimento: https://visitorconsultoria.tomticket.com/kb/";
const MODELOS = {
  "detalhamento-horas": {
    nome:"Padrão · Detalhamento de serviços por hora (modelo CARDIOS)",
    titulo:"DETALHAMENTO DE SERVIÇOS PRESTADOS",
    tipos:["REMOTO","PRESENCIAL"],
    minimo:{REMOTO:120, PRESENCIAL:480},
    obsPadrao:OBS_HORAS,
    vencDia:10
  }
};
const MODELO_PADRAO = "detalhamento-horas";
const INTRO_SUST = "O registro e controle dos serviços prestados ficam disponíveis no HelpDesk do cliente reunidos dos anexos e registros detalhados das atividades realizadas.\n\nAcesso ao histórico de Atendimento:\n🔒 Área do Cliente: https://visitorconsultoria.tomticket.com/helpdesk";
const OBS_SUST = "Acesso ao histórico de Atendimento:\n🔒 Área do Cliente: https://visitorconsultoria.tomticket.com/helpdesk | 🎓 Base de Conhecimento: https://visitorconsultoria.tomticket.com/kb/";
const MODELOS_BASE = JSON.parse(JSON.stringify(MODELOS));
let modelosDb = {};
function aplicarModelos(){ for(const k of Object.keys(MODELOS)) delete MODELOS[k]; Object.assign(MODELOS, JSON.parse(JSON.stringify(MODELOS_BASE)));
  Object.entries(modelosDb).forEach(([k,m])=>{ MODELOS[k]={...(MODELOS[k]||{}), ...m, tipos:(m.tipos&&m.tipos.length?m.tipos:["REMOTO","PRESENCIAL"])}; }); }
const modeloDe = r => MODELOS[r&&r.modelo] || MODELOS[MODELO_PADRAO];
const secoesDe = r => { const M=modeloDe(r); return M.rateio && Array.isArray(M.secoes) ? M.secoes : []; };
function secaoPorTexto(secs, txt, org){ const sq=x=>norm(x).replace(/\s+/g,""); const t=sq(txt), o=norm(org);
  let best=null, bl=-1; secs.forEach(sc=>{ const p=sq(sc.prefixo); if(p && t.startsWith(p) && p.length>bl){ best=sc; bl=p.length; } });
  if(!best && o) best=secs.find(sc=>{ const tc=clientes[sc.tomadorId]; const w=tc?norm(tc.nome).split(/\s+/)[0]:""; return w && o.includes(w); });
  return best? best.id : (secs[0]? secs[0].id : ""); }
const isSust = r => modeloDe(r).tipo==="sustentacao";
const isSem = r => modeloDe(r).tipo==="semanal";
const isFixo = r => isSust(r) || isSem(r);
function semanasDe(ini,fim,M){ const out=[]; if(!ini||!fim||fim<ini) return out;
  if(M&&M.semPor==="mes") return [{ini, fim, os:"", descricao:""}]; let d=ini, sem=null, n=0;
  while(d<=fim && n<62){ const w=dowOf(d); if(w>=1&&w<=5){ if(!sem||w===1||addDays(sem.fim,3)<d){ sem={ini:d,fim:d,os:"",descricao:""}; out.push(sem); } sem.fim=d; } d=addDays(d,1); n++; }
  return out; }
const itensContrato = r => { const M=modeloDe(r); return Array.isArray(M.itensContrato)? M.itensContrato : []; };
const DOW = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
function pascoa(y){ const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1; return y+"-"+pad(mo)+"-"+pad(da); }
function feriado(iso){ const md=iso.slice(5); const fx={"01-01":"Confraternização","04-21":"Tiradentes","05-01":"Dia do Trabalho","09-07":"Independência","10-12":"N. Sra. Aparecida","11-02":"Finados","11-15":"Proclamação da República","11-20":"Consciência Negra","12-25":"Natal"};
  if(fx[md]) return fx[md]; const p=pascoa(+iso.slice(0,4)); if(iso===addDays(p,-2)) return "Sexta-feira Santa"; if(iso===addDays(p,-47)) return "Carnaval"; if(iso===addDays(p,60)) return "Corpus Christi"; return ""; }
const dowOf = iso => new Date(iso+"T12:00:00").getDay();
function diasPeriodo(r){ const out=[]; if(!r.periodoIni||!r.periodoFim||r.periodoFim<r.periodoIni) return out; let d=r.periodoIni; let n=0; while(d<=r.periodoFim && n<62){ out.push(d); d=addDays(d,1); n++; } return out; }
function previstoAuto(r,ic){ return diasPeriodo(r).filter(d=>(ic.dias||[]).includes(dowOf(d))).length; }
function saldoDe(r){ const ics=itensContrato(r); const sd=r.saldo||{}; const prev=sd.previsto||{};
  const linhas=ics.map(ic=>{ const p=(prev[ic.id]!==undefined&&prev[ic.id]!==""&&prev[ic.id]!==null)? +prev[ic.id] : previstoAuto(r,ic); const real=(r.agenda||[]).filter(a=>a.itemId===ic.id).length; return {ic, previsto:p, realizado:real, saldo:real-p}; });
  const tot={previsto:linhas.reduce((a,l)=>a+l.previsto,0), realizado:linhas.reduce((a,l)=>a+l.realizado,0)}; tot.saldo=tot.realizado-tot.previsto;
  const anterior=+sd.anterior||0; return {linhas, tot, anterior, atual:anterior+tot.saldo}; }
const sgn = n => (n>0?"+":n<0?"−":"+")+pad(Math.abs(n));
function notasDe(r){ // uma nota por empresa tomadora
  const secs=secoesDe(r); const itens=(r.itens||[]).filter(it=>it.atividade||it.horas);
  if(!secs.length){ const t=calc(r); return [{tid:r.clienteId, min:t.min, val:t.val, secoes:[]}]; }
  const by={};
  secs.forEach(sc=>{ const tid=sc.tomadorId||r.clienteId; by[tid]=by[tid]||{tid, min:0, val:0, secoes:[]}; by[tid].secoes.push(sc.nome); });
  itens.forEach(it=>{ const sc=secs.find(x=>x.id===it.secao)||secs[0]; const tid=sc.tomadorId||r.clienteId; const m=parseHoras(it.horas); by[tid].min+=m; by[tid].val+=valItem(r,it); });
  return Object.values(by).sort((a,b)=>(a.tid===r.clienteId?-1:0)-(b.tid===r.clienteId?-1:0));
}
const CORPO_PADRAO = "Prestação de serviços de consultoria – {servico}.\nCompetência: {competencia}. Período: {periodo}.\nVencimento: {vencimento}.";
// conta bancária e sócios ficam no banco (coleção config), fora do código, que é público
const SEM_RODAPE = "Dados de Pagamento: [FALTA CADASTRAR config/empresa.rodapeNota]";
let rodapeNota = SEM_RODAPE;
const comRodape = t => { t=String(t||"").replace(/\s+$/,""); return (t.includes("Dados de Pagamento")||/Forma de Pagamento/i.test(t)) ? t : (t? t+"\n\n" : "")+rodapeNota; };
const DOCS_PADRAO = "Relatório de detalhamento de serviços prestados (PDF)\nNota Fiscal de Serviços";
const EMAIL_ASSUNTO = "NOTA FISCAL DE SERVIÇOS - {mmaaaa}";
const EMAIL_PADRAO = "Olá,\n**{contato}.**\n\nVocê está recebendo a sua Fatura referente aos serviços prestados pela [@VISITOR CONSULTORIA](https://www.visitorconsultoria.com) no mês de **{competencia}.**\n\n**Resumo das Informações de Faturamento:**\n\n**Item:** {item} {competencia}\nPeríodo: **[ {periodo_ate} ]**\n**Vencimento: {vencimento}**\n\n\n**Documentos Anexos:**\n{documentos}\n\nDesde já nos colocamos à disposição para qualquer esclarecimento.";
function emailHTML(txt){ // **negrito**, [texto](https://link) e lista de anexos depois de "Documentos Anexos:"
  const inl=t=>esc(t).replace(/\*\*([^*]+?)\*\*/g,"<b>$1</b>").replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g,"$1<i><u>$2</u></i>").replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g,'<a href="$2">$1</a>');
  const lines=String(txt||"").split("\n"); const out=[]; let inList=false, afterDocs=false;
  for(const l of lines){
    if(afterDocs && l.trim()){ if(!inList){ out.push('<ul style="margin:4px 0">'); inList=true; } out.push("<li>"+inl(l.replace(/^[-•*]\s+/,""))+"</li>"); continue; }
    if(inList){ out.push("</ul>"); inList=false; afterDocs=false; }
    if(/documentos? anexos?\s*:/i.test(l)){ out.push(inl(l)+"<br>"); afterDocs=true; continue; }
    out.push(l.trim()? inl(l)+"<br>" : "<br>");
  }
  if(inList) out.push("</ul>");
  return '<div style="font-family:Segoe UI,Calibri,Arial,sans-serif;font-size:14px;line-height:1.45;color:#222">'+out.join("")+"</div>";
}
const emailPlain = txt => String(txt||"").replace(/\*\*([^*]+?)\*\*/g,"$1").replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g,"$1$2").replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g,"$1");

/* ---------- Utilitários ---------- */
const $ = s => root.querySelector(s);
const $$ = s => root.querySelectorAll(s);
const MESES = ["JANEIRO","FEVEREIRO","MARÇO","ABRIL","MAIO","JUNHO","JULHO","AGOSTO","SETEMBRO","OUTUBRO","NOVEMBRO","DEZEMBRO"];
const brl = new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
const num2 = new Intl.NumberFormat("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const esc = s => String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2,"0");
const todayISO = () => { const d=new Date(); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); };
const soData = v => String(v).replace(/[^\d-]/g,"");
const brDate = iso => iso ? soData(iso).split("-").reverse().join("/") : "—";
const compLabel = c => { if(!c) return "—"; const [y,m]=soData(c).split("-"); return (MESES[+m-1]||"")+"/"+y; };
const compLabelShort = c => { if(!c) return "—"; const [y,m]=soData(c).split("-"); const n=MESES[+m-1]||""; return n.slice(0,1)+n.slice(1).toLowerCase()+" "+y; };
const addDays = (iso,n) => { const d=new Date(iso+"T12:00:00"); d.setDate(d.getDate()+n); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); };
const prevComp = c => { let [y,m]=c.split("-").map(Number); m--; if(m<1){m=12;y--;} return y+"-"+pad(m); };
const daysIn = (y,m) => new Date(y,m,0).getDate();
function periodoCorte(comp,d){ // ex.: corte 21 e competência 2026-07 => 21/06/2026 a 20/07/2026
  const p=prevComp(comp); const [py,pm]=p.split("-").map(Number); const [y,m]=comp.split("-").map(Number);
  return { ini:p+"-"+pad(Math.min(d,daysIn(py,pm))), fim:comp+"-"+pad(Math.min(d-1,daysIn(y,m))) };
}
function parseParcelas(s){ return String(s||"").split(/[;,]/).map(x=>x.trim()).filter(Boolean).map(x=>{ const m=x.match(/^(\d{1,2})\s*[:=-]\s*(\d+(?:[.,]\d+)?)\s*%?$/); return m?{dia:+m[1],pct:parseFloat(m[2].replace(",","."))}:null; }).filter(Boolean); }
function parcelasDe(r,c){ const ps=parseParcelas(c&&c.parcelas); if(!ps.length||!r.competencia) return []; const n=nextComp(r.competencia); const [y,m]=n.split("-").map(Number); const val=+r.totalValor||calc(r).val;
  return ps.map((p,i)=>({n:i+1, data:n+"-"+pad(Math.min(p.dia,daysIn(y,m))), pct:p.pct, valor:Math.round(val*p.pct)/100})); }
const nextComp = c => { let [y,m]=c.split("-").map(Number); m++; if(m>12){m=1;y++;} return y+"-"+pad(m); };
const vencFor = (comp,dia) => { if(!comp) return ""; const n=nextComp(comp); const [y,m]=n.split("-").map(Number); return n+"-"+pad(Math.min(+dia||10,daysIn(y,m))); }; // dia 31 em mês curto cai no último dia
function parseMoney(s){ if(typeof s==="number") return s; s=String(s||"").replace(/[^\d,.-]/g,""); if(!s) return 0; if(s.includes(",")) s=s.replace(/\./g,"").replace(",","."); const v=parseFloat(s); return isFinite(v)?v:0; }
function parseHoras(s){ s=String(s||"").trim(); if(!s) return 0;
  if(s.includes(":")){ const p=s.split(":").map(x=>parseInt(x,10)||0); return p[0]*60+(p[1]||0); }
  const v=parseFloat(s.replace(",",".")); return isFinite(v)?Math.round(v*60):0; }
const fmtHM = m => pad(Math.floor(m/60))+":"+pad(m%60);
const fmtHMS = m => fmtHM(m)+":00";
const slug = s => String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_|_$/g,"");
const norm = s => String(s==null?"":s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function toast(msg){ const t=document.createElement("div"); t.className="toast"; t.setAttribute("role","status"); t.textContent=msg; root.appendChild(t); setTimeout(()=>t.remove(),2600); }
const erroMsg = (err,padrao) => (err&&err.regra&&err.message) ? err.message : padrao; // recusas de regra da API aparecem com o motivo
function store(k,v){ try{ if(v===undefined) return JSON.parse(localStorage.getItem(k)||"null"); if(v===null) localStorage.removeItem(k); else localStorage.setItem(k,JSON.stringify(v)); }catch{ /* sem armazenamento local */ } return null; }
function mdBold(text){ // negrito automático: asteriscos iniciais, linhas que terminam em ":" e rótulos antes de um link; **texto** também vale
  const inline=t=>esc(t).replace(/\*\*([^*]+?)\*\*/g,"<b>$1</b>");
  return String(text||"").split("\n").map(line=>{
    let m;
    if(/^\s*\*+\s/.test(line) && !/^\s*\*\*[^*\s]/.test(line)){ m=line.match(/^(\s*\*+)(\s[\s\S]*)$/); return "<b>"+esc(m[1])+"</b>"+inline(m[2]); }
    if(/:\s*$/.test(line)) return "<b>"+inline(line)+"</b>";
    if((m=line.match(/^([^:]{1,60}:)(\s*https?:\/\/[\s\S]*)$/))){ const lead=m[1].match(/^([^A-Za-zÀ-ÿ0-9]*)([\s\S]*)$/); return esc(lead[1])+"<b>"+esc(lead[2])+"</b>"+esc(m[2]); }
    return inline(line);
  }).join("\n");
}

/* ---------- Estado ---------- */
let db=null, clientes={}, relatorios=[], loaded=false;
let cur=null; // relatório no editor
let editCliId=null;

function blankReport(cli, modeloForcado){
  const c = cli || null;
  const modelo = (modeloForcado && MODELOS[modeloForcado]) ? modeloForcado : ((c && c.modelo) || MODELO_PADRAO);
  const M = MODELOS[modelo] || MODELOS[MODELO_PADRAO];
  let comp = todayISO().slice(0,7);
  const corte = c && +c.diaCorte;
  // período: dia seguinte ao fim do último relatório do cliente até hoje
  let ini = comp+"-01", fim = todayISO();
  if(c){ const last = relatorios.filter(r=>r.clienteId===c.id && r.periodoFim).sort((a,b)=>b.periodoFim.localeCompare(a.periodoFim))[0]; if(last) ini = addDays(last.periodoFim,1); }
  if(corte){ // período fixo: dia de corte do mês anterior até a véspera do corte no mês da competência (último período já fechado)
    if(+todayISO().slice(8,10) < corte) comp = prevComp(comp);
    const p=periodoCorte(comp,corte); ini=p.ini; fim=p.fim; }
  const taxa = c ? (c.taxaHora||0) : 130;
  if(M.tipo==="sustentacao"||M.tipo==="semanal"){ // mês fechado: o mês anterior completo
    comp = prevComp(todayISO().slice(0,7)); const [yy,mm]=comp.split("-").map(Number); ini=comp+"-01"; fim=comp+"-"+pad(daysIn(yy,mm)); }
  const lastS = c && M.tipo==="sustentacao" ? relatorios.filter(r=>r.clienteId===c.id && r.agenda && r.modelo===modelo && r.competencia<comp).sort((a,b)=>b.competencia.localeCompare(a.competencia))[0] : null;
  const lastW = c && M.tipo==="semanal" ? relatorios.filter(r=>r.clienteId===c.id && r.semanas && r.modelo===modelo && r.competencia<comp).sort((a,b)=>b.competencia.localeCompare(a.competencia))[0] : null;
  const valorFixo = M.naoRecorrente ? 0 : ((+M.valorMensal)||(c&&+c.valorMensal)||0);
  const extra = M.tipo==="semanal" ? { semanas:semanasDe(ini,fim,M), backlog: (lastW && M.semBacklog!==false)? JSON.parse(JSON.stringify(lastW.backlog||[])) : [], texto:"", valorContrato:valorFixo }
    : M.tipo==="sustentacao" ? { agenda:[], saldo:{anterior: lastS? saldoDe(lastS).atual : 0, previsto:{}}, valorContrato:valorFixo, objeto:M.objeto||"", intro:M.intro||"" } : {};
  return { ...extra, id:null, clienteId:c?c.id:"", modelo,
    cliente:{ nome:c?c.nome:"", sigla:c?(c.sigla||""):"", contato:c?(c.contato||""):"", servico:M.servico||(c?(c.servico||""):"") },
    taxaHora:taxa, periodoIni:ini, periodoFim:fim, competencia:comp, emissao:todayISO(),
    vencimento:(parcelasDe({competencia:comp,itens:[]},c)[0]||{}).data||vencFor(comp,(c&&c.vencDia)||M.vencDia), status:"rascunho",
    observacoes:(c && c.observacoes && (c.modelo||MODELO_PADRAO)===modelo) ? c.observacoes : (M.obsPadrao||(c&&c.observacoes)||""),
    itens: (M.tipo==="sustentacao"||M.tipo==="semanal") ? [] : [ newItem() ] };
}
// taxa por consultor no cadastro do cliente: [{nome,taxa,repasse}]
function taxasCli(c){ const t=c&&c.taxasConsultor; return Array.isArray(t)?t:[]; }
function taxaCliCons(c,nome){ const k=consKey(nome||""); return k? taxasCli(c).find(x=>consKey(x.nome)===k) : null; }
const taxaItem = (r,it) => (+it.taxa>0)? +it.taxa : (+r.taxaHora||0);
const valItem = (r,it) => Math.round(parseHoras(it.horas)/60*taxaItem(r,it)*100)/100;
function aplicaTaxaCons(it){ const t=taxaCliCons(clientes[cur.clienteId],it.consultor); if(t&&+t.taxa) it.taxa=+t.taxa; else delete it.taxa; }
function parseTaxasTxt(txt){ return String(txt||"").split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{ const p=l.split(/[;|\t]/).map(x=>x.trim()); return {nome:(p[0]||"").toUpperCase(), taxa:parseMoney(p[1]||""), repasse:parseMoney(p[2]||"")}; }).filter(x=>x.nome); }
function taxasTxt(c){ return taxasCli(c).map(x=>[x.nome, x.taxa?num2.format(x.taxa):"", x.repasse?num2.format(x.repasse):""].join("; ")).join("\n"); }
function newItem(){ return { os:"", tipo:"REMOTO", data:todayISO(), consultor:"", atividade:"", horas:"" }; }
function calc(r){
  if(isFixo(r)) return {min:0, val:+r.valorContrato||0};
  const itens=r.itens||[];
  if(r.historico && !itens.some(it=>it.horas)) return {min:+r.totalMinutos||0, val:+r.totalValor||0}; // carregado da planilha, sem detalhamento
  let min=0, val=0;
  for(const it of itens){ min+=parseHoras(it.horas); val+=valItem(r,it); }
  return {min, val};
}

/* ---------- Navegação ---------- */
function show(v){
  if(!VIEWS.includes(v)) v="historico";
  VIEWS.forEach(x=>{ $("#view-"+x).hidden = x!==v; });
  if(v==="editor") requestAnimationFrame(fitSheet);
  if(v==="faturar") renderFat();
  if(v==="repasses") renderRepasses();
  if(v==="fechamentos") renderFech();
  aoMudarTela(v);
  window.scrollTo(0,0);
}
function navegar(v){ // clique no menu do topo
  if(v==="editor" && (!cur || cur.id)) openEditor(blankReport(null));
  show(v);
}
root.addEventListener("click",e=>{ const a=e.target.closest("[data-ir]"); if(a){ e.preventDefault(); show(a.dataset.ir); } });

/* ---------- Trava dos meses fechados ----------
   Nota que está num fechamento "fechado": relatório e faturamento ficam só para leitura (menos previsão, pagamento e situação).
   Quando só o repasse foi fechado (a nota ainda não), ficam travados apenas os repasses e a exclusão. Reabrir o fechamento libera.
   A API repete a mesma regra em lib/faturamentoMensal.mjs. */
let fechOk=false, edLocked=null, edDirty=false;
function lockDe(rid){ const L={nota:"",rep:"",repMax:-1}; if(!rid) return L;
  Object.values(fechamentos).forEach(f=>{ if(f.status!=="fechado") return; const m=f.mes||f.id;
    if((f.notas||[]).some(n=>n.relId===rid)) L.nota=m;
    (f.repSocios||[]).forEach(p=>{ if(p.relId===rid){ L.rep=m; L.repMax=Math.max(L.repMax,+p.i); } }); });
  return L; }
const lockKey = L => [L.nota,L.rep,L.repMax].join("|");
const lockMsg = m => "Fechado em "+compLabel(m)+". Para alterar, reabra o fechamento.";
const despFechada = id => { const f=Object.values(fechamentos).find(f=>f.status==="fechado"&&(f.despesas||[]).some(d=>d.id===id)); return f?(f.mes||f.id):""; };
function podeGravar(){ if(fechOk) return true; toast("Os fechamentos ainda não carregaram. Tente de novo em instantes."); return false; }
function syncEditor(){ // aplica ou retira a trava no relatório aberto
  if(!cur) return; const m=lockDe(cur.id).nota, box=$("#ed-lock");
  if(m && edLocked!==cur.id){ const salvo=relatorios.find(x=>x.id===cur.id); if(!salvo) return; const perdeu=edDirty;
    edLocked=cur.id; clearTimeout(draftTimer); store(DRAFT_KEY,null); openEditor(salvo); if(perdeu) toast("Mês fechado: as alterações não salvas deste relatório foram descartadas."); return; }
  if(!m) edLocked=null;
  $$("#form input,#form select,#form textarea,#form button").forEach(el=>{ if(["btn-pdf","btn-html","btn-go-fat"].includes(el.id)) return;
    if(m && !el.disabled){ el.disabled=true; el.dataset.lk="1"; } else if(!m && el.dataset.lk){ el.disabled=false; delete el.dataset.lk; } });
  box.hidden=!m; if(m) box.innerHTML=`<b>Fechado em ${esc(compLabel(m))}.</b> Este relatório está só para consulta. Para alterar, reabra o mês em <a href="#" data-ir="fechamentos">Fechamentos</a>.`;
}

/* ---------- Editor ---------- */
function openEditor(r){
  edDirty=false;
  cur = JSON.parse(JSON.stringify(r)); cur.itens=cur.itens||[];
  fillClienteSelect(cur.clienteId||"");
  $("#r-nome").value = cur.cliente.nome||""; $("#r-contato").value=cur.cliente.contato||""; $("#r-servico").value=cur.cliente.servico||"";
  $("#r-taxa").value = cur.taxaHora? num2.format(cur.taxaHora):"";
  $("#r-pedido").value=cur.pedido||""; $("#r-ini").value=cur.periodoIni||""; $("#r-fim").value=cur.periodoFim||""; $("#r-comp").value=cur.competencia||""; $("#r-emissao").value=cur.emissao||"";
  $("#r-obs").value=cur.observacoes||""; $("#r-status").value=cur.status||"rascunho"; $("#r-venc").value=cur.vencimento||"";
  $("#ed-title").textContent = cur.id ? "Relatório "+(cur.cliente.nome||"")+" · "+compLabelShort(cur.competencia) : "Novo relatório";
  $("#ed-sub").textContent = cur.id ? "Alterações só ficam no histórico quando você salvar." : "Escolha o cliente: o modelo, a taxa e as observações vêm do cadastro dele.";
  $("#save-state").textContent = ""; $("#btn-go-fat").disabled=!cur.id;
  updModeloHint();
  renderItems(); renderModo(); renderSheet(); syncEditor();
}
function fillClienteSelect(v){
  const sel=$("#r-cliente"); if(v===undefined) v=(cur&&cur.clienteId)||"";
  const list=Object.values(clientes).filter(c=>c.ativo!==false||c.id===v).sort((a,b)=>a.nome.localeCompare(b.nome));
  sel.innerHTML='<option value="">— Sem cadastro (preencher à mão) —</option>'+list.map(c=>`<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join("");
  sel.value=clientes[v]?v:"";
}
function updModeloHint(){ const M=MODELOS[cur.modelo]||MODELOS[MODELO_PADRAO]; $("#r-modelo-hint").textContent="Modelo: "+M.nome;
  const sel=$("#r-modelo"); sel.innerHTML=Object.entries(MODELOS).map(([k,m])=>`<option value="${esc(k)}">${esc(m.nome)}</option>`).join(""); sel.value=MODELOS[cur.modelo]?cur.modelo:MODELO_PADRAO; }
$("#r-modelo").addEventListener("change",e=>{ const c=clientes[cur.clienteId]||null; const fresh=blankReport(c, e.target.value);
  const keepItems=cur.itens.some(it=>it.atividade||it.horas) && !(MODELOS[e.target.value]||{}).tipo; if(keepItems) fresh.itens=cur.itens;
  if(!c){ fresh.cliente={...cur.cliente}; } manterDados(fresh,cur); fresh.id=cur.id; openEditor(fresh); dirty(); });
function manterDados(fresh,old){ // ao trocar cliente/modelo, não perde o que já foi preenchido no relatório
  ["competencia","periodoIni","periodoFim","emissao","pedido"].forEach(k=>{ if(old[k]) fresh[k]=old[k]; });
  // guarda as listas mesmo quando o modelo muda de tipo, para voltar ao modelo anterior sem perder nada
  if((old.semanas||[]).some(w=>w.os)) fresh.semanas=old.semanas; if((old.backlog||[]).length) fresh.backlog=old.backlog; if(old.texto) fresh.texto=old.texto;
  if((old.agenda||[]).length) fresh.agenda=old.agenda; if(old.saldo&&(old.agenda||[]).length) fresh.saldo=old.saldo;
  if(old.valorContrato && !fresh.valorContrato) fresh.valorContrato=old.valorContrato; }

$("#r-cliente").addEventListener("change",e=>{
  const c=clientes[e.target.value];
  const keepItems = cur.itens.some(it=>it.atividade||it.horas) && !(MODELOS[(c&&c.modelo)||MODELO_PADRAO]||{}).tipo;
  const fresh=blankReport(c||null);
  if(keepItems) fresh.itens=cur.itens;
  const mesmoCliente = cur.clienteId && c && c.id===cur.clienteId;
  if(mesmoCliente) manterDados(fresh,cur);
  fresh.id = (cur.id && (!cur.clienteId || mesmoCliente)) ? cur.id : null; // trocar o cliente de um relatório salvo cria um relatório novo, sem apagar o original
  openEditor(fresh); dirty();
});
const bind=(sel,fn)=>$(sel).addEventListener("input",e=>{ fn(e.target.value); renderSheet(); renderTotals(); dirty(); });
bind("#r-nome",v=>cur.cliente.nome=v); bind("#r-contato",v=>cur.cliente.contato=v); bind("#r-servico",v=>cur.cliente.servico=v);
bind("#r-taxa",v=>{ cur.taxaHora=parseMoney(v); renderItemValues(); $$("#items [data-k=taxa]").forEach(x=>x.placeholder="Taxa "+num2.format(+cur.taxaHora||0)); });
bind("#r-ini",v=>{ cur.periodoIni=v; if(isSust(cur)) renderSust(); });
bind("#r-fim",v=>{ cur.periodoFim=v; if(isSust(cur)) renderSust(); });
bind("#r-comp",v=>{ cur.competencia=v; if(!v) return; const M=MODELOS[cur.modelo]||MODELOS[MODELO_PADRAO]; const c=clientes[cur.clienteId];
  cur.vencimento=(parcelasDe(cur,c)[0]||{}).data||vencFor(v,(c&&c.vencDia)||M.vencDia); $("#r-venc").value=cur.vencimento;
  if(isFixo(cur)){ const [yy,mm]=v.split("-").map(Number); cur.periodoIni=v+"-01"; cur.periodoFim=v+"-"+pad(daysIn(yy,mm)); $("#r-ini").value=cur.periodoIni; $("#r-fim").value=cur.periodoFim;
    if(isSust(cur)) renderSust(); if(isSem(cur) && !(cur.semanas||[]).some(w=>w.os)){ cur.semanas=semanasDe(cur.periodoIni,cur.periodoFim,modeloDe(cur)); renderSem(); } }
  else if(c&&+c.diaCorte){ const p=periodoCorte(v,+c.diaCorte); cur.periodoIni=p.ini; cur.periodoFim=p.fim; $("#r-ini").value=p.ini; $("#r-fim").value=p.fim; } });
bind("#r-emissao",v=>cur.emissao=v); bind("#r-pedido",v=>cur.pedido=v.trim()); bind("#r-obs",v=>cur.observacoes=v);
bind("#r-status",v=>cur.status=v); bind("#r-venc",v=>cur.vencimento=v);

function renderItems(){
  const M=MODELOS[cur.modelo]||MODELOS[MODELO_PADRAO]; const secs=secoesDe(cur);
  const box=$("#items");
  box.innerHTML = `<div class="item item-head"><span>O.S.</span><span>Tipo</span><span>Data</span><span>Horas</span><span>Valor (R$)</span></div>`;
  cur.itens.forEach((it,i)=>{
    const row=document.createElement("div"); row.className="item"+(secs.length?" has-sec":""); row.dataset.i=i;
    row.innerHTML=`
      <input aria-label="Número da O.S." data-k="os" id="it-os-${i}" placeholder="O.S." value="${esc(it.os||"")}">
      ${secs.length?`<select class="c-sec" aria-label="Empresa do rateio" data-k="secao" id="it-sec-${i}">${secs.map(sc=>`<option value="${esc(sc.id)}" ${(it.secao||secs[0].id)===sc.id?"selected":""}>${esc(sc.nome)}</option>`).join("")}</select>`:""}
      <select aria-label="Tipo" data-k="tipo" id="it-tipo-${i}">${M.tipos.map(t=>`<option ${t===it.tipo?"selected":""}>${esc(t)}</option>`).join("")}</select>
      <input type="date" aria-label="Data" data-k="data" id="it-data-${i}" value="${esc(it.data)}">
      <input aria-label="Consultor" placeholder="Consultor" data-k="consultor" id="it-cons-${i}" value="${esc(it.consultor)}">
      <input class="c-tx" aria-label="Taxa hora desta atividade" data-k="taxa" id="it-tx-${i}" inputmode="decimal" title="Taxa hora desta atividade (vazio = taxa do relatório)" placeholder="Taxa ${esc(num2.format(+cur.taxaHora||0))}" value="${+it.taxa>0?esc(num2.format(+it.taxa)):""}">
      <input class="c-ativ" aria-label="Atividade" data-k="atividade" id="it-ativ-${i}" placeholder="Descreva a atividade" value="${esc(it.atividade)}">
      <input aria-label="Horas" data-k="horas" id="it-hrs-${i}" placeholder="03:00" inputmode="numeric" value="${esc(it.horas)}">
      <span class="val" data-val></span>
      <button type="button" class="icon-btn" aria-label="Remover atividade" data-del title="Remover">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 4h10M6.5 4V2.5h3V4M5 4l.6 9h4.8L11 4"/></svg></button>
      <span class="warn" data-warn hidden></span>`;
    box.appendChild(row);
  });
  renderItemValues(); renderTotals();
}
function renderItemValues(){
  const M=MODELOS[cur.modelo]||MODELOS[MODELO_PADRAO];
  $$("#items .item[data-i]").forEach(row=>{
    const it=cur.itens[+row.dataset.i]; const m=parseHoras(it.horas);
    row.querySelector("[data-val]").textContent = m? num2.format(valItem(cur,it)) : "—";
    const w=row.querySelector("[data-warn]"); const minimo=M.minimo&&M.minimo[it.tipo];
    if(m && minimo && m<minimo){ w.hidden=false; w.textContent=`Abaixo do período mínimo ${it.tipo.toLowerCase()} (${fmtHM(minimo)} por solicitação).`; } else w.hidden=true;
  });
}
$("#items").addEventListener("input",e=>{
  const row=e.target.closest(".item[data-i]"); if(!row||!e.target.dataset.k) return;
  const itx=cur.itens[+row.dataset.i], k=e.target.dataset.k;
  if(k==="taxa"){ const v=parseMoney(e.target.value); if(v>0) itx.taxa=v; else delete itx.taxa; }
  else { itx[k]=e.target.value; if(k==="consultor"){ aplicaTaxaCons(itx); const tx=row.querySelector("[data-k=taxa]"); if(tx) tx.value=+itx.taxa>0?num2.format(itx.taxa):""; } }
  renderItemValues(); renderTotals(); renderSheet(); dirty();
});
$("#btn-taxas").addEventListener("click",()=>{ const c=clientes[cur.clienteId]; if(!taxasCli(c).length){ toast("Este cliente não tem taxas por consultor no cadastro."); return; }
  cur.itens.forEach(aplicaTaxaCons); renderItems(); renderSheet(); dirty(); toast("Taxas por consultor aplicadas"); });
$("#items").addEventListener("click",e=>{
  const b=e.target.closest("[data-del]"); if(!b) return;
  const i=+b.closest(".item").dataset.i; cur.itens.splice(i,1); if(!cur.itens.length) cur.itens.push(newItem());
  renderItems(); renderSheet(); dirty();
});
$("#btn-add").addEventListener("click",()=>{
  const last=cur.itens[cur.itens.length-1]; const it=newItem(); if(last){ it.consultor=last.consultor; it.tipo=last.tipo; if(last.secao) it.secao=last.secao; }
  cur.itens.push(it); renderItems(); renderSheet(); dirty();
  const el=$("#it-ativ-"+(cur.itens.length-1)); if(el) el.focus();
});
$("#btn-sort").addEventListener("click",()=>{ cur.itens.sort((a,b)=>String(a.data).localeCompare(String(b.data))); renderItems(); renderSheet(); dirty(); });
function renderTotals(){ const t=calc(cur); $("#t-horas").textContent=fmtHM(t.min); $("#t-valor").textContent=brl.format(t.val);
  const ns=notasDe(cur);
  $("#t-notas").innerHTML = ns.length>1 ? ns.map(n=>`<div><span class="lbl">Nota ${esc((clientes[n.tid]||{}).nome||"—")}</span><strong style="font-size:20px">${esc(brl.format(n.val))}</strong></div>`).join("") : ""; }

function dirty(){ edDirty=true; $("#save-state").textContent = cur.id ? "Alterações não salvas" : "Não salvo"; clearTimeout(draftTimer); draftTimer=setTimeout(()=>{ if(!encerrado) store(DRAFT_KEY,cur); },400); }

/* ---------- Contrato de sustentação: agenda do mês ---------- */
function renderModo(){ const s=isSust(cur), w=isSem(cur); $$("#form .only-sust").forEach(el=>el.hidden=!s); $$("#form .only-sem").forEach(el=>el.hidden=!w); $$("#form .only-horas").forEach(el=>el.hidden=s||w); if(s) renderSust(); if(w) renderSem(); }
/* ---------- Contrato mensal: 1 O.S. por semana + backlog ---------- */
const BK_STATUS=["","Novo","Em andamento","Testes Iniciado","Respondido, aguardando resposta do cliente","Aguardando cliente","Pausado","Concluído"];
function renderSem(){
  if(!isSem(cur)) return; cur.semanas=cur.semanas||[]; cur.backlog=cur.backlog||[]; const M=modeloDe(cur);
  $("#sem-list").innerHTML = cur.semanas.length ? cur.semanas.map((w,i)=>`<div class="sem-row" data-si="${i}">
      <input type="date" data-sk="ini" aria-label="Data inicial" value="${esc(w.ini)}"><input type="date" data-sk="fim" aria-label="Data final" value="${esc(w.fim)}">
      <input data-sk="os" aria-label="O.S. da semana" placeholder="O.S." value="${esc(w.os||"")}"><input data-sk="descricao" aria-label="Descrição" placeholder="Descrição" value="${esc(w.descricao||M.semDescricao||"")}">
      <button type="button" class="icon-btn" data-sdel aria-label="Remover">×</button></div>`).join("") : (M.semPor==="mes" ? '<p class="hint">Nenhuma O.S. Use “+ O.S.”.</p>' : '<p class="hint">Nenhuma semana. Use “Recalcular semanas pelo período”.</p>');
  $("#bk-title").textContent="Backlog · "+((M.semBacklogTitulo||"Outras solicitações").toLowerCase());
  $("#bk-list").innerHTML = cur.backlog.length ? `<div class="bk-row hint" style="font-weight:700"><span>O.S.</span><span>Assunto</span><span>Data</span><span>Status</span><span></span></div>`+cur.backlog.map((b,i)=>`<div class="bk-row" data-bi="${i}">
      <input data-bk="os" aria-label="O.S." value="${esc(b.os||"")}"><input data-bk="assunto" aria-label="Assunto" value="${esc(b.assunto||"")}"><input type="date" data-bk="data" aria-label="Data" value="${esc(b.data||"")}">
      <select data-bk="status" aria-label="Status">${[...new Set([...BK_STATUS, ...(b.status&&!BK_STATUS.includes(b.status)?[b.status]:[])])].map(o=>`<option ${o===(b.status||"")?"selected":""}>${esc(o)}</option>`).join("")}</select><button type="button" class="icon-btn" data-bdel aria-label="Remover solicitação">×</button></div>`).join("")
    : '<p class="hint">Nenhuma solicitação no backlog.</p>';
  $("#sem-valor").value=cur.valorContrato?num2.format(cur.valorContrato):"";
  $("#sem-valor-hint").textContent = M.naoRecorrente ? "Pedido de projeto (não recorrente): informe o valor deste pedido. Uso interno, não aparece no relatório." : "Uso interno para a nota. Não aparece no relatório. Vem do cadastro do cliente.";
  $("#sem-texto-box").hidden=!M.textoLongo; if(M.textoLongo){ $("#sem-texto").value=cur.texto||""; $("#sem-texto-lbl").textContent=M.textoTitulo||"Relato das atividades"; }
  $("#bk-box").hidden = M.semBacklog===false;
  const porOS=M.semPor==="mes";
  $("#card-sem > h3").textContent = porOS ? "Ordens de serviço (O.S.)" : "Semanas do mês";
  $("#sem-hint").textContent = porOS ? "Uma linha por O.S. Informe o número e as datas De e Até (uma O.S. pode durar vários dias). A descrição vem do modelo e pode ser alterada." : "Uma O.S. por semana. As semanas vêm do período (segunda a sexta); informe o número da O.S. de cada uma. A descrição vem do modelo e pode ser alterada em cada semana.";
  $("#sem-add").textContent = porOS ? "+ O.S." : "+ Semana"; $("#sem-recalc").hidden = porOS;
}
$("#sem-texto").addEventListener("input",e=>{ cur.texto=e.target.value; renderSheet(); dirty(); });
$("#sem-list").addEventListener("input",e=>{ const r=e.target.closest("[data-si]"); if(!r||!e.target.dataset.sk) return; cur.semanas[+r.dataset.si][e.target.dataset.sk]=e.target.value; renderSheet(); dirty(); });
$("#sem-list").addEventListener("click",e=>{ const b=e.target.closest("[data-sdel]"); if(!b) return; cur.semanas.splice(+b.closest("[data-si]").dataset.si,1); renderSem(); renderSheet(); dirty(); });
$("#sem-add").addEventListener("click",()=>{ const porOS=modeloDe(cur).semPor==="mes"; const last=cur.semanas[cur.semanas.length-1]; const ini=porOS?(cur.periodoIni||todayISO()):(last&&last.fim?addDays(last.fim,3):cur.periodoIni||todayISO()); cur.semanas.push({ini, fim:porOS?(cur.periodoFim||ini):addDays(ini,4), os:"", descricao:""}); renderSem(); renderSheet(); dirty(); });
$("#sem-recalc").addEventListener("click",e=>{ const b=e.currentTarget; if(cur.semanas.some(w=>w.os) && b.dataset.confirm!=="1"){ b.dataset.confirm="1"; b.textContent="Confirmar: apaga as O.S. digitadas"; setTimeout(()=>{ b.dataset.confirm=""; b.textContent="Recalcular semanas pelo período"; },4000); return; }
  b.dataset.confirm=""; b.textContent="Recalcular semanas pelo período"; cur.semanas=semanasDe(cur.periodoIni,cur.periodoFim,modeloDe(cur)); renderSem(); renderSheet(); dirty(); });
$("#bk-list").addEventListener("change",e=>{ const r=e.target.closest("[data-bi]"); if(!r||e.target.dataset.bk!=="status") return; cur.backlog[+r.dataset.bi].status=e.target.value; renderSheet(); dirty(); });
$("#bk-list").addEventListener("input",e=>{ const r=e.target.closest("[data-bi]"); if(!r||!e.target.dataset.bk) return; cur.backlog[+r.dataset.bi][e.target.dataset.bk]=e.target.value; renderSheet(); dirty(); });
$("#bk-list").addEventListener("click",e=>{ const b=e.target.closest("[data-bdel]"); if(!b) return; cur.backlog.splice(+b.closest("[data-bi]").dataset.bi,1); renderSem(); renderSheet(); dirty(); });
$("#bk-add").addEventListener("click",()=>{ cur.backlog.push({os:"",assunto:"",data:"",status:""}); renderSem(); renderSheet(); dirty(); const el=$('#bk-list [data-bi="'+(cur.backlog.length-1)+'"] [data-bk="os"]'); if(el) el.focus(); });
$("#sem-valor").addEventListener("input",e=>{ cur.valorContrato=parseMoney(e.target.value); dirty(); });
async function carregarXLSX(){ try{ return await libs.xlsx(); }catch{ toast("O leitor de planilhas não carregou. Recarregue a página."); return null; } }
$("#bk-imp").addEventListener("click",()=>$("#bk-file").click());
$("#bk-file").addEventListener("change",async e=>{ const campo=e.target, f=campo.files[0]; if(!f) return;
  const XLSX=await carregarXLSX(); if(!XLSX) return;
  try{ const wb=XLSX.read(await f.arrayBuffer(),{type:"array",cellDates:false}); campo.value=""; const ws=wb.Sheets[wb.SheetNames[0]]; const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:""});
    const find=(h,list)=>h.findIndex(x=>list.some(k=>norm(x)===k||norm(x).startsWith(k)));
    const hi=rows.findIndex(r=>r.some(x=>["protocolo","#","o.s","os","chamado"].includes(norm(x))) && r.some(x=>["assunto","titulo"].includes(norm(x))));
    if(hi<0){ toast("Não achei as colunas Protocolo e Assunto na planilha."); return; }
    const h=rows[hi]; const ci={os:find(h,["protocolo","#","o.s","os","chamado"]), assunto:find(h,["assunto","titulo"]), data:find(h,["data de abertura","data de criacao","abertura","criacao","data"]), status:find(h,["status","situacao"])};
    const novos=rows.slice(hi+1).filter(r=>String(r[ci.os]||"").trim()&&String(r[ci.assunto]||"").trim()).map(r=>({os:String(r[ci.os]).trim().replace(/^#/,""), assunto:String(r[ci.assunto]).trim(), data:ci.data>=0?(cellDate(r[ci.data])||""):"", status:ci.status>=0?String(r[ci.status]||"").trim():""}));
    if(!novos.length){ toast("Nenhuma solicitação encontrada na planilha."); return; }
    const byOs={}; cur.backlog.forEach(b=>{ byOs[String(b.os).replace(/^#/,"")]=b; });
    cur.backlog=novos.map(n=>({...(byOs[n.os]||{}), ...n, status:n.status||(byOs[n.os]||{}).status||""}));
    renderSem(); renderSheet(); dirty(); toast(novos.length+" solicitações no backlog (a lista anterior foi substituída pela planilha)");
  }catch{ toast("Não foi possível ler a planilha."); } });
function renderSust(){
  if(!isSust(cur)) return; cur.agenda=cur.agenda||[]; cur.saldo=cur.saldo||{anterior:0,previsto:{}};
  const ics=itensContrato(cur); const dias=diasPeriodo(cur);
  const cal=$("#sust-cal");
  if(!ics.length){ cal.innerHTML='<p class="hint" style="grid-column:1/-1">O modelo deste cliente ainda não tem itens de contrato. Cadastre-os na aba Modelos.</p>'; }
  else { let h=["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].map(d=>`<div class="dow">${d}</div>`).join("");
    if(dias.length){ const off=(dowOf(dias[0])+6)%7; for(let i=0;i<off;i++) h+='<div class="day out"></div>'; }
    dias.forEach(d=>{ const f=feriado(d), w=dowOf(d);
      h+=`<div class="day${f?" fer":""}"><div class="dn"><span>${+d.slice(8)}</span>${f?`<small>${esc(f)}</small>`:""}</div>${ics.map(ic=>{ const on=cur.agenda.some(a=>a.data===d&&a.itemId===ic.id); const pv=(ic.dias||[]).includes(w)&&!f;
        return `<button type="button" class="chip-d${pv?" prev":""}" data-dia="${d}" data-ic="${esc(ic.id)}" aria-pressed="${on}" title="${esc(ic.rotulo||ic.nome)} · ${brDate(d)}">${esc(ic.sigla||ic.nome)}</button>`; }).join("")}</div>`; });
    cal.innerHTML=h; }
  const list=[...cur.agenda].sort((a,b)=>a.data.localeCompare(b.data)||String(a.itemId).localeCompare(String(b.itemId)));
  $("#sust-list").innerHTML = list.length ? list.map(a=>{ const ic=ics.find(x=>x.id===a.itemId)||{}; const k=cur.agenda.indexOf(a);
    return `<div class="ag-row" data-ag="${k}"><div class="ag-h"><span>${esc(DOW[dowOf(a.data)])} ${esc(brDate(a.data))} · ${esc(ic.rotulo||ic.nome||"Item removido")}</span><button type="button" class="icon-btn" data-agdel aria-label="Remover este dia">×</button></div>
      <input data-ak="protocolo" aria-label="Protocolo" placeholder="Protocolo (#979)" value="${esc(a.protocolo||"")}">
      <input data-ak="consultor" aria-label="Consultor" placeholder="Consultor" value="${esc(a.consultor||"")}">
      <textarea data-ak="atividades" aria-label="Atividades do dia" placeholder="Uma atividade por linha">${esc(a.atividades||"")}</textarea></div>`; }).join("")
    : '<p class="hint" style="margin-top:8px">Nenhum dia marcado ainda.</p>';
  renderSaldo();
  $("#sust-ant").value=+cur.saldo.anterior||0; $("#sust-valor").value=cur.valorContrato?num2.format(cur.valorContrato):"";
}
function renderSaldo(){ const sd=saldoDe(cur);
  $("#sust-saldo").innerHTML=sd.linhas.map(l=>`<tr><td>${esc(l.ic.nome)}</td><td class="n"><input data-prev="${esc(l.ic.id)}" type="number" min="0" aria-label="Dias previstos ${esc(l.ic.nome)}" value="${l.previsto}"></td><td class="n">${l.realizado}</td><td class="n">${sgn(l.saldo)}</td></tr>`).join("")
    +`<tr><td><b>Total do período</b></td><td class="n"><b>${sd.tot.previsto}</b></td><td class="n"><b>${sd.tot.realizado}</b></td><td class="n"><b>${sgn(sd.tot.saldo)}</b></td></tr><tr><td colspan="4" class="hint">Saldo atual: ${sgn(sd.atual)} (saldo anterior + realizado − previsto). Os previstos contam todos os dias da agenda contratada no período, inclusive feriados: remaneje o feriado marcando outro dia no calendário. Ajuste o número se precisar.</td></tr>`; }
function novoDia(d,icId){ const ic=itensContrato(cur).find(x=>x.id===icId)||{}; const prev=[...cur.agenda].reverse().find(a=>a.itemId===icId);
  return {data:d, itemId:icId, consultor:(prev&&prev.consultor)||ic.consultor||"", protocolo:"", atividades:""}; }
$("#sust-cal").addEventListener("click",e=>{ const b=e.target.closest("[data-dia]"); if(!b||edLocked) return;
  const d=b.dataset.dia, ic=b.dataset.ic; const k=cur.agenda.findIndex(a=>a.data===d&&a.itemId===ic);
  if(k>=0){ const a=cur.agenda[k]; if((a.atividades||a.protocolo) && b.dataset.confirm!=="1"){ b.dataset.confirm="1"; toast("Este dia já tem atividades. Clique de novo para desmarcar."); setTimeout(()=>{ b.dataset.confirm=""; },3000); return; } cur.agenda.splice(k,1); }
  else cur.agenda.push(novoDia(d,ic));
  renderSust(); renderSheet(); dirty(); });
$("#sust-fill").addEventListener("click",()=>{ const ics=itensContrato(cur); let n=0;
  diasPeriodo(cur).forEach(d=>{ if(feriado(d)) return; const w=dowOf(d); ics.forEach(ic=>{ if((ic.dias||[]).includes(w) && !cur.agenda.some(a=>a.data===d&&a.itemId===ic.id)){ cur.agenda.push(novoDia(d,ic.id)); n++; } }); });
  renderSust(); renderSheet(); dirty(); toast(n? n+" dias marcados pela agenda (feriados ficaram de fora)":"Os dias da agenda já estão marcados"); });
$("#sust-clear").addEventListener("click",e=>{ const b=e.currentTarget; if(cur.agenda.some(a=>a.atividades||a.protocolo) && b.dataset.confirm!=="1"){ b.dataset.confirm="1"; b.textContent="Confirmar: apaga as atividades"; setTimeout(()=>{ b.dataset.confirm=""; b.textContent="Desmarcar todos"; },4000); return; }
  b.dataset.confirm=""; b.textContent="Desmarcar todos"; cur.agenda=[]; renderSust(); renderSheet(); dirty(); });
$("#sust-list").addEventListener("input",e=>{ const row=e.target.closest("[data-ag]"); if(!row||!e.target.dataset.ak) return; cur.agenda[+row.dataset.ag][e.target.dataset.ak]=e.target.value; renderSheet(); dirty(); });
$("#sust-list").addEventListener("click",e=>{ const b=e.target.closest("[data-agdel]"); if(!b) return; cur.agenda.splice(+b.closest("[data-ag]").dataset.ag,1); renderSust(); renderSheet(); dirty(); });
$("#sust-saldo").addEventListener("change",e=>{ const k=e.target.dataset.prev; if(!k) return; cur.saldo.previsto=cur.saldo.previsto||{}; cur.saldo.previsto[k]=e.target.value===""?"":Math.max(0,parseInt(e.target.value,10)||0); renderSaldo(); renderSheet(); dirty(); });
$("#sust-ant").addEventListener("input",e=>{ cur.saldo.anterior=parseInt(e.target.value,10)||0; renderSaldo(); renderSheet(); dirty(); });
$("#sust-valor").addEventListener("input",e=>{ cur.valorContrato=parseMoney(e.target.value); dirty(); });

/* ---------- Importar planilha de O.S. (TomTicket ou similar) ---------- */
const CAMPOS = [
  {k:"os",   nome:"Nº da O.S.",   sin:["protocolo","o.s","os","n° o.s","numero","chamado","ticket"]},
  {k:"atividade", nome:"Atividade", sin:["assunto","atividade","descricao","titulo"]},
  {k:"horas", nome:"Horas",       sin:["tempo de trabalho","horas","tempo","duracao","apontamento"]},
  {k:"data",  nome:"Data da O.S.", sin:["data da o.s (chamado externo)","data da o.s (chamado interno)","data da o.s","data"]},
  {k:"data2", nome:"Data (reserva)", sin:["data de finalizacao","finalizacao","fechamento"]},
  {k:"consultor", nome:"Consultor", sin:["consultor (chamado externo)","consultor (chamado interno)","consultor","responsavel","atendente"]},
  {k:"org",   nome:"Organização (filtro)", sin:["organizacao","empresa","cliente"]}
];
function serialToISO(v){ const d=new Date(Math.round((v-25569)*86400000)); return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate()); }
function cellDate(v){
  if(v==null||v==="") return "";
  if(typeof v==="number") return serialToISO(v);
  if(v instanceof Date) return v.getFullYear()+"-"+pad(v.getMonth()+1)+"-"+pad(v.getDate());
  const s=String(v).trim(); let m;
  if((m=s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1]+"-"+m[2]+"-"+m[3];
  if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3]+"-"+pad(m[2])+"-"+pad(m[1]);
  return "";
}
function cellMin(v){
  if(v==null||v==="") return 0;
  if(typeof v==="number") return Math.round(v*1440);
  return parseHoras(String(v));
}
function autoMap(header, saved){
  const H=header.map(norm), map={};
  CAMPOS.forEach(c=>{
    if(saved && saved[c.k]!=null && saved[c.k]<header.length && norm(header[saved[c.k]])===saved["_"+c.k]){ map[c.k]=saved[c.k]; return; }
    let idx=-1;
    for(const sname of c.sin){ idx=H.findIndex((h,i)=>h===sname && !Object.values(map).includes(i)); if(idx>=0) break; }
    if(idx<0) for(const sname of c.sin){ idx=H.findIndex((h,i)=>h.startsWith(sname) && !Object.values(map).includes(i)); if(idx>=0) break; }
    map[c.k]=idx;
  });
  // segunda coluna de consultor/data (ex.: chamado interno) entra como alternativa
  map.data_alt = H.findIndex((h,i)=>i!==map.data && h.startsWith("data da o.s"));
  map.consultor_alt = H.findIndex((h,i)=>i!==map.consultor && h.startsWith("consultor"));
  return map;
}
function impRows(){
  const M=imp.map, get=(r,k)=> (M[k]!=null&&M[k]>=0)? r[M[k]] : "";
  const exist=new Set(cur.itens.map(it=>String(it.os||"").trim()).filter(Boolean));
  const cliKey=norm(cur.cliente.nome).split(/\s+/)[0]||"";
  return imp.rows.map((r,i)=>{
    const os=String(get(r,"os")||"").trim();
    const data=cellDate(get(r,"data"))||cellDate(M.data_alt>=0?r[M.data_alt]:"")||cellDate(get(r,"data2"));
    const consultor=String(get(r,"consultor")||(M.consultor_alt>=0?r[M.consultor_alt]:"")||"").trim();
    const org=String(get(r,"org")||"");
    const min=cellMin(get(r,"horas"));
    const notes=[];
    if(os && exist.has(os)) notes.push("já está no relatório");
    if(data && cur.periodoIni && data<cur.periodoIni) notes.push("antes do período");
    if(data && cur.periodoFim && data>cur.periodoFim) notes.push("depois do período");
    if(org && cliKey && !secoesDe(cur).length && !norm(org).includes(cliKey)) notes.push("outra organização");
    if(!min) notes.push("sem horas");
    return {i, os, atividade:String(get(r,"atividade")||"").trim(), data, consultor, org, min, notes};
  }).filter(x=>x.atividade||x.os);
}
function renderImport(){
  const box=$("#imp"); if(!imp){ box.hidden=true; box.innerHTML=""; return; }
  box.hidden=false;
  const rows=impRows();
  if(!imp.sel){ imp.sel=new Set(rows.filter(r=>!r.notes.length).map(r=>r.i)); }
  const opts=k=>`<option value="-1">— não usar —</option>`+imp.header.map((h,i)=>`<option value="${i}" ${imp.map[k]===i?"selected":""}>${esc(h||("Coluna "+(i+1)))}</option>`).join("");
  const nsel=rows.filter(r=>imp.sel.has(r.i)).length;
  const hsel=rows.filter(r=>imp.sel.has(r.i)).reduce((a,r)=>a+r.min,0);
  box.innerHTML=`<h4>${esc(imp.nome)} · ${rows.length} O.S. encontradas</h4>
    <div class="hint">Marquei as O.S. dentro do período ${esc(brDate(cur.periodoIni))} a ${esc(brDate(cur.periodoFim))} que ainda não estão no relatório. Todas entram como REMOTO: troque para PRESENCIAL na coluna Tipo quando for o caso.</div>
    <details style="margin-top:8px"><summary class="hint" style="cursor:pointer">Colunas da planilha (o mapeamento fica salvo no cadastro do cliente)</summary>
      <div class="map">${CAMPOS.map(c=>`<div class="field"><label for="map-${c.k}">${esc(c.nome)}</label><select id="map-${c.k}" data-map="${c.k}">${opts(c.k)}</select></div>`).join("")}</div>
    </details>
    <div class="imp-wrap" style="margin-top:10px"><table class="imp-tbl"><thead><tr><th><input type="checkbox" id="imp-all" aria-label="Marcar todas" ${nsel===rows.length&&rows.length?"checked":""}></th><th>O.S.</th><th>Tipo</th><th>Data</th><th>Atividade</th><th>Horas</th><th>Consultor</th></tr></thead><tbody>
    ${rows.map(r=>`<tr class="${imp.sel.has(r.i)?"":"off"}"><td><input type="checkbox" data-sel="${r.i}" aria-label="Incluir O.S. ${esc(r.os)}" ${imp.sel.has(r.i)?"checked":""}></td><td>${esc(r.os)}</td><td><select data-tipo="${r.i}" aria-label="Tipo da O.S. ${esc(r.os)}" style="padding:4px 6px;background:var(--surface)">${(MODELOS[cur.modelo]||MODELOS[MODELO_PADRAO]).tipos.map(t=>`<option ${(imp.tipos[r.i]||"REMOTO")===t?"selected":""}>${esc(t)}</option>`).join("")}</select></td><td style="white-space:nowrap">${esc(brDate(r.data))}</td><td>${esc(r.atividade)}${r.notes.length?`<div class="note">${esc(r.notes.join(" · "))}</div>`:""}</td><td>${esc(fmtHM(r.min))}</td><td>${esc(r.consultor)}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="actions" style="margin-top:10px">
      <button class="btn primary small" type="button" id="imp-add" ${nsel?"":"disabled"}>Adicionar ${nsel} O.S. (${fmtHM(hsel)})</button>
      <button class="btn small ghost" type="button" id="imp-period">Ajustar período às O.S. marcadas</button>
      <button class="btn small ghost" type="button" id="imp-cancel">Cancelar</button>
    </div>`;
}
$("#btn-imp").addEventListener("click",()=>$("#imp-file").click());
$("#imp-file").addEventListener("change",async e=>{
  const campo=e.target, f=campo.files[0]; if(!f) return;
  const XLSX=await carregarXLSX(); if(!XLSX) return;
  try{
    const wb=XLSX.read(await f.arrayBuffer(),{type:"array"}); campo.value="";
    const ws=wb.Sheets[wb.SheetNames[0]];
    const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:""});
    // cabeçalho = primeira linha com pelo menos 3 nomes de coluna conhecidos
    const allSin=CAMPOS.flatMap(c=>c.sin);
    let hi=aoa.findIndex(row=>row.filter(v=>{const n=norm(v); return n && allSin.some(s=>n===s||n.startsWith(s));}).length>=3);
    if(hi<0) hi=0;
    const header=aoa[hi].map(v=>String(v||"").trim());
    const rows=aoa.slice(hi+1).filter(r=>r.some(v=>v!==""&&v!=null));
    const c=clientes[cur.clienteId];
    imp={nome:f.name, header, rows, map:autoMap(header, c&&c.mapaImport), sel:null, tipos:{}};
    renderImport();
    $("#imp").scrollIntoView({behavior:"smooth",block:"nearest"});
  }catch{ toast("Não consegui ler esta planilha. Envie um .xlsx ou .csv."); }
});
$("#imp").addEventListener("change",e=>{
  if(e.target.dataset.map){ imp.map[e.target.dataset.map]=+e.target.value; imp.sel=null; renderImport(); return; }
  if(e.target.dataset.tipo){ imp.tipos[+e.target.dataset.tipo]=e.target.value; return; }
  if(e.target.id==="imp-all"){ const rows=impRows(); imp.sel=new Set(e.target.checked?rows.map(r=>r.i):[]); renderImport(); return; }
  if(e.target.dataset.sel){ const i=+e.target.dataset.sel; if(e.target.checked) imp.sel.add(i); else imp.sel.delete(i); renderImport(); }
});
$("#imp").addEventListener("click",e=>{
  if(e.target.id==="imp-cancel"){ imp=null; renderImport(); return; }
  if(e.target.id==="imp-period"){
    const ds=impRows().filter(r=>imp.sel.has(r.i)&&r.data).map(r=>r.data).sort(); if(!ds.length) return;
    cur.periodoIni=ds[0]; cur.periodoFim=ds[ds.length-1]; $("#r-ini").value=cur.periodoIni; $("#r-fim").value=cur.periodoFim;
    imp.sel=new Set([...imp.sel]); renderImport(); renderSheet(); dirty(); return;
  }
  if(e.target.id==="imp-add"){
    const add=impRows().filter(r=>imp.sel.has(r.i)).sort((a,b)=>a.data.localeCompare(b.data));
    cur.itens=cur.itens.filter(it=>it.atividade||it.horas);
    add.forEach(r=>cur.itens.push({os:r.os, secao:secaoPorTexto(secoesDe(cur), r.atividade, r.org), tipo:imp.tipos[r.i]||"REMOTO", data:r.data, consultor:r.consultor, atividade:r.atividade.toUpperCase(), horas:fmtHM(r.min)})); cur.itens.forEach(it=>{ if(!(+it.taxa>0)) aplicaTaxaCons(it); });
    if(!cur.itens.length) cur.itens.push(newItem());
    // guarda o mapeamento no cadastro do cliente
    const c=clientes[cur.clienteId];
    if(db && c){ const mp={}; CAMPOS.forEach(f=>{ mp[f.k]=imp.map[f.k]; mp["_"+f.k]=imp.map[f.k]>=0?norm(imp.header[imp.map[f.k]]):""; }); db.doc("clientes/"+c.id).update({mapaImport:mp}).catch(()=>{}); }
    imp=null; renderImport(); renderItems(); renderSheet(); dirty();
    toast(add.length+" O.S. adicionadas");
  }
});

/* ---------- Folha A4 ---------- */
const rodapeFolha = () => `<div class="sh-spacer"></div><div class="sh-foot"><div class="co">${esc(EMISSOR.nome)}</div><div><b>Endereço:</b> ${esc(EMISSOR.endereco)}</div><div><b>Tel.:</b> ${esc(EMISSOR.tel)} | <b>eMail:</b> ${esc(EMISSOR.email)} | <b>Site:</b> ${esc(EMISSOR.site)}</div><div class="bar"></div></div>`;
function sheetSustHTML(r){
  const M=modeloDe(r); const ics=itensContrato(r); const sd=saldoDe(r);
  const ag=[...(r.agenda||[])].sort((a,b)=>b.data.localeCompare(a.data)||String(a.itemId).localeCompare(String(b.itemId)));
  const rows=ag.map(a=>{ const ic=ics.find(x=>x.id===a.itemId)||{}; const linhas=String(a.atividades||"").split("\n").map(x=>x.replace(/^\s*[•\-*]\s*/,"").trim()).filter(Boolean);
    return `<tr><td class="c">${esc(a.protocolo?(String(a.protocolo).startsWith("#")?a.protocolo:"#"+a.protocolo):"")}</td><td class="c">${esc(brDate(a.data))}</td><td class="c">${esc(ic.rotulo||ic.nome||"")}</td><td class="at">${linhas.map(l=>"• "+esc(l)).join("<br>")}</td></tr>`; }).join("")
    || '<tr class="sh-empty"><td colspan="4">Os dias marcados no calendário aparecem aqui.</td></tr>';
  const obs=fillObs(r).replace(/\{taxa\}/g,"");
  return `
  <div class="sh-head"><img src="${LOGO_DARK}" alt="Visitor"><h1>${esc(M.titulo||"DETALHAMENTO DE SERVIÇOS PRESTADOS")}</h1></div>
  <table class="sh-info3"><tbody>
    <tr><td colspan="2" style="width:45%"><b>Cliente:</b> ${esc(r.cliente.nome)}</td><td colspan="2"><b>Serviço:</b> ${esc(r.cliente.servico)}</td></tr>
    ${(r.objeto||"").trim()?`<tr><td colspan="4" style="white-space:pre-wrap"><b>Objeto:</b> ${esc(r.objeto)}</td></tr>`:""}
    <tr><td colspan="4"><b>Contato:</b> ${esc(r.cliente.contato)}</td></tr>
    <tr><td colspan="2"><b>Período:</b> ${brDate(r.periodoIni)} até ${brDate(r.periodoFim)}</td><td><b>Competência:</b> ${compLabel(r.competencia)}</td><td><b>Data de Emissão:</b> ${brDate(r.emissao)}</td></tr>
  </tbody></table>
  <div class="sh-h2">DETALHAMENTO DOS SERVIÇOS</div>
  ${(r.intro||"").trim()?`<div class="sh-intro">${mdBold(r.intro)}</div>`:""}
  <table class="sh-tbl sust" style="margin-top:14px"><colgroup><col style="width:10%"><col style="width:12%"><col style="width:28%"><col></colgroup>
    <thead><tr><th>Protocolo</th><th>Data</th><th>Item</th><th>Resumo das atividades</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sh-h2">SALDO DE DIAS</div>
  <table class="sh-saldo"><thead><tr><th>Item</th><th>Dias previstos</th><th>Realizado</th><th>Saldo</th></tr></thead><tbody>
    ${sd.linhas.map(l=>`<tr><td>${esc(l.ic.nome)}</td><td class="n">${pad(l.previsto)}</td><td class="n">${pad(l.realizado)}</td><td class="n">${l.saldo?sgn(l.saldo):"00"}</td></tr>`).join("")}
    <tr class="tot"><td>TOTAL PERÍODO</td><td class="n">${pad(sd.tot.previsto)}</td><td class="n">${pad(sd.tot.realizado)}</td><td class="n">${sd.tot.saldo?sgn(sd.tot.saldo):"00"}</td></tr>
    <tr class="ant"><td colspan="2">(*) SALDO ANTERIOR: ${sgn(sd.anterior)}</td><td colspan="2">(**) SALDO ATUAL: ${sgn(sd.atual)}</td></tr>
    <tr class="leg"><td colspan="4">(*) Dias acumulados para compensação do período anterior.<br>(**) Dias acumulados para compensação para os próximos períodos.</td></tr>
  </tbody></table>
  ${obs.trim()?`<div class="sh-h2">OUTRAS INFORMAÇÕES</div><div class="sh-obs">${mdBold(obs)}</div>`:""}
  ${rodapeFolha()}`;
}
const fillObs = r => String(r.observacoes||"").replace(/\{mes_ref\}/g,(r.competencia||"").split("-").reverse().join("/")).replace(/\{pedido\}/g,()=>r.pedido||"").replace(/\{valor\}/g,()=>brl.format(calc(r).val));
function textoLongoHTML(txt){
  const inl=t=>{ let h=esc(t).replace(/\*\*([^*]+?)\*\*/g,"<b>$1</b>"); if(!/<b>/.test(h)){ const m=h.match(/^([^:]{2,60}):\s/); if(m) h="<b>"+m[1]+":</b> "+h.slice(m[0].length); } return h; };
  const out=[]; let ul=false; const close=()=>{ if(ul){ out.push("</ul>"); ul=false; } };
  String(txt).split("\n").forEach(raw=>{ const l=raw.trim(); if(!l){ close(); return; }
    let m;
    if((m=l.match(/^[•\-*]\s*(.+)$/)) && !/^\*\*/.test(l)){ if(!ul){ out.push("<ul>"); ul=true; } out.push("<li>"+inl(m[1])+"</li>"); return; }
    close();
    if((m=l.match(/^(\d{1,2})[.)]\s+(.+)$/))){ out.push(`<div class="tl-n"><span>${m[1]}.</span><span>${esc(m[2]).replace(/\*\*/g,"")}</span></div>`); return; }
    if(l.length<=60 && !/[.:;]$/.test(l) && !/:\s/.test(l)){ out.push(`<div class="tl-h">${esc(l).replace(/\*\*/g,"")}</div>`); return; }
    out.push(`<div class="tl-p">${inl(l)}</div>`); });
  close(); return out.join(""); }
function sheetSemHTML(r){
  const M=modeloDe(r); const c=clientes[r.clienteId]||{};
  const os = x => { x=String(x||"").trim(); return x? (x.startsWith("#")?x:"#"+x) : ""; };
  const sem=(r.semanas||[]).map(w=>`<tr><td class="c">${esc(M.semTipo||"SUSTENTAÇÃO")}</td><td class="c">${esc(brDate(w.ini))} À ${esc(brDate(w.fim))}</td><td class="ds"><b>${esc([os(w.os), w.descricao||M.semDescricao||""].filter(Boolean).join(" - "))}</b>${M.semSubtexto?`<small>${esc(M.semSubtexto)}</small>`:""}</td></tr>`).join("")
    || '<tr class="sh-empty"><td colspan="3">As semanas do período aparecem aqui.</td></tr>';
  const tl=textoLongoHTML(r.texto||"");
  const bk=(M.semBacklog===false?[]:(r.backlog||[])).filter(b=>b.os||b.assunto).map(b=>`<tr><td><b>${esc(os(b.os))}</b></td><td>${esc(b.assunto)}</td><td class="c">${esc(brDate(b.data))}</td><td>${esc(b.status)}</td></tr>`).join("");
  const obs=fillObs(r).replace(/\{taxa\}/g,"");
  return `
  <div class="sh-head"><img src="${LOGO_DARK}" alt="Visitor"><h1>${esc(M.titulo||"DETALHAMENTO DE SERVIÇOS PRESTADOS")}</h1></div>
  <table class="sh-info3"><tbody>
    <tr><td colspan="2"><b>Cliente:</b> ${esc(c.razaoSocial||r.cliente.nome)}</td></tr>
    <tr><td colspan="2"><b>Serviço:</b> ${esc(r.cliente.servico)}</td></tr>
    <tr><td style="width:45%"><b>Competência:</b> ${compLabel(r.competencia)}</td><td><b>Data de Emissão:</b> ${brDate(r.emissao)}</td></tr>
  </tbody></table>
  <div class="sh-h2">DETALHAMENTO DOS SERVIÇOS</div>
  <table class="sh-tbl sem"><colgroup><col style="width:14%"><col style="width:24%"><col></colgroup>
    <thead><tr><th>Tipo</th><th>Período</th><th>Descrição</th></tr></thead><tbody>${sem}</tbody></table>
  ${M.textoLongo&&tl?`${M.textoTitulo?`<div class="sh-h2">${esc(M.textoTitulo)}</div>`:""}<div class="sh-texto">${tl}</div>`:""}
  ${bk?`<div class="sh-h2">${esc(M.semBacklogTitulo||"OUTRAS SOLICITAÇÕES")}</div>
  <table class="sh-tbl bk"><colgroup><col style="width:8%"><col><col style="width:12%"><col style="width:27%"></colgroup>
    <thead><tr><th>#</th><th>Assunto</th><th>Data</th><th>Status</th></tr></thead><tbody>${bk}</tbody></table>`:""}
  ${obs.trim()?`<div class="sh-h2">OBSERVAÇÕES</div><div class="sh-obs">${mdBold(obs)}</div>`:""}
  ${rodapeFolha()}`;
}
function sheetHTML(r){
  if(isSem(r)) return sheetSemHTML(r);
  if(isSust(r)) return sheetSustHTML(r);
  const M=MODELOS[r.modelo]||MODELOS[MODELO_PADRAO]; const taxa=+r.taxaHora||0; const itens=r.itens||[];
  const obs=fillObs(r).replace(/\{taxa\}/g,()=>"$"+num2.format(taxa));
  const hasOS = itens.some(it=>it.os); const ncol = hasOS?7:6;
  const secs = secoesDe(r);
  const rowsOf = list => list.map(it=>{ const m=parseHoras(it.horas);
    return `<tr>${hasOS?`<td class="c">${esc(it.os||"")}</td>`:""}<td class="c">${esc(it.tipo)}</td><td class="c">${esc(it.data)}</td><td class="c">${esc(it.consultor)}</td><td>${esc(it.atividade)}</td><td class="c">${m?fmtHMS(m):""}</td><td class="r">${m?num2.format(valItem(r,it)):""}</td></tr>`; }).join("")
    || `<tr class="sh-empty"><td colspan="${ncol}">As atividades aparecem aqui conforme você preenche.</td></tr>`;
  const tabela = (titulo, list) => { const mm=list.reduce((a,it)=>a+parseHoras(it.horas),0), vv=list.reduce((a,it)=>a+valItem(r,it),0);
    return `<div class="sh-h2 sub">${esc(titulo)}</div>
  <table class="sh-tbl">
    <colgroup>${hasOS?'<col style="width:6%">':''}<col style="width:9%"><col style="width:11%"><col style="width:14%"><col><col style="width:10%"><col style="width:11%"></colgroup>
    <thead><tr>${hasOS?"<th>O.S.</th>":""}<th>Tipo</th><th>Data</th><th>Consultor</th><th>Atividade</th><th>Horas</th><th>Valor ($)</th></tr></thead>
    <tbody>${rowsOf(list)}
      <tr class="tot"><td colspan="${ncol-2}" class="lab">TOTAL GERAL</td><td class="box">${fmtHMS(mm)}</td><td class="box r">${num2.format(vv)}</td></tr>
    </tbody></table>`; };
  const itensOk = itens.filter(it=>it.atividade||it.horas);
  const blocos = secs.length
    ? secs.map(sc=>({t:sc.nome, l:itensOk.filter(it=>(it.secao||secs[0].id)===sc.id)})).filter((b,i)=>b.l.length||(!itensOk.length&&i===0)).map(b=>tabela(b.t,b.l)).join("")
    : tabela(r.cliente.nome, itensOk);
  return `
  <div class="sh-head"><img src="${LOGO_DARK}" alt="Visitor"><h1>${esc(M.titulo)}</h1></div>
  <table class="sh-info"><tbody>
    <tr><td><b>Cliente:</b> ${esc(r.cliente.nome)}</td><td><b>Serviço:</b> ${esc(r.cliente.servico)}</td></tr>
    <tr><td><b>Contato:</b> ${esc(r.cliente.contato)}</td><td><b>Data de Emissão:</b> ${brDate(r.emissao)}</td></tr>
    <tr><td><b>Período:</b> ${brDate(r.periodoIni)} até ${brDate(r.periodoFim)}</td><td><b>Competência:</b> ${compLabel(r.competencia)}</td></tr>
  </tbody></table>
  <div class="sh-h2">DETALHAMENTO DOS SERVIÇOS</div>
  ${blocos}
  <div class="sh-h2">OBSERVAÇÕES</div>
  <div class="sh-obs">${mdBold(obs)}</div>
  ${rodapeFolha()}`;
}
let sheetRaf=0;
function renderSheet(){ cancelAnimationFrame(sheetRaf); sheetRaf=requestAnimationFrame(()=>{ $("#sheet").innerHTML=sheetHTML(cur); fitSheet(); }); }
function fitSheet(){
  const fr=$("#sheet-frame"), sh=$("#sheet"); if(!fr.offsetWidth) return;
  const s=fr.offsetWidth/794; sh.style.transform=`scale(${s})`; fr.style.height=(sh.offsetHeight*s)+"px";
}
window.addEventListener("resize",fitSheet);

/* ---------- Salvar ---------- */
$("#form").addEventListener("submit",async e=>{
  e.preventDefault();
  if(!cur.cliente.nome.trim()){ toast("Preencha o nome do cliente."); $("#r-nome").focus(); return; }
  if(!cur.competencia){ toast("Informe a competência."); $("#r-comp").focus(); return; }
  if(!db){ toast("Histórico indisponível: use Baixar PDF."); return; }
  if(!podeGravar()) return; { const m=lockDe(cur.id).nota; if(m){ toast(lockMsg(m)); syncEditor(); return; } }
  const t=(cur.historico && !cur.itens.some(it=>it.horas) && !(cur.agenda||[]).length && !(cur.semanas||[]).length) ? {min:+cur.totalMinutos||0, val:+cur.totalValor||0} : calc(cur);
  const id=cur.id||uid(); const aberto=cur;
  const body={...cur, totalMinutos:t.min, totalValor:t.val, atualizadoEm:new Date().toISOString()};
  delete body.id;
  body.itens=cur.itens.filter(it=>it.atividade||it.horas);
  if(!body.criadoEm) body.criadoEm=body.atualizadoEm;
  const latest=relatorios.find(x=>x.id===id); if(latest) ["nf","repasses","corpoNota","documentos","codigos","emailTexto","notas"].forEach(k=>{ if(latest[k]!==undefined) body[k]=latest[k]; else delete body[k]; });
  const btn=$("#btn-save"); btn.disabled=true;
  try{ await db.doc("relatorios/"+id).set(body); aberto.id=id; aberto.criadoEm=body.criadoEm;
    if(cur===aberto){ edDirty=false; clearTimeout(draftTimer); store(DRAFT_KEY,null);
      $("#save-state").textContent="Salvo às "+new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
      $("#ed-title").textContent="Relatório "+cur.cliente.nome+" · "+compLabelShort(cur.competencia); $("#btn-go-fat").disabled=false; }
    toast("Relatório salvo no histórico");
  }catch(err){ toast(erroMsg(err,"Não foi possível salvar. Tente de novo.")); }
  btn.disabled=false; syncEditor();
});

/* ---------- Downloads ---------- */
const fileBase = r => { const suf=slug(modeloDe(r).arquivoSufixo||""); return (isFixo(r)?"RELATORIO_DE_ATIVIDADES_":"RELATORIO_DE_DESPESAS_")+(slug(r.cliente.sigla)||slug((r.cliente.nome||"CLIENTE").split(" ")[0]))+"_"+(r.competencia||"").replace("-","")+(suf?"_"+suf:""); };
async function htmlParaPDF(classe, html){ // desenha a folha fora da tela e devolve o PDF em bytes
  const { jsPDF, html2canvas } = await libs.pdf();
  const host=document.createElement("div"); host.style.cssText="position:fixed;left:-10000px;top:0;width:794px;background:#fff";
  const css=document.createElement("style"); css.textContent=folhaCss;
  const sh=document.createElement("div"); sh.className=classe; sh.innerHTML=html;
  host.append(css,sh); document.body.appendChild(host);
  try{
    await Promise.all(['400 34px "Bebas Neue"','400 11px Montserrat','700 11px Montserrat'].map(f=>document.fonts.load(f).catch(()=>{}))); await document.fonts.ready;
    await Promise.all([...sh.querySelectorAll("img")].map(i=>i.decode().catch(()=>{})));
    const canvas=await html2canvas(sh,{scale:2,backgroundColor:"#ffffff",useCORS:true,logging:false});
    return canvasPDF(jsPDF,canvas).output("arraybuffer");
  } finally{ host.remove(); }
}
async function baixarPDF(nome, classe, html){
  toast("Gerando PDF…");
  try{ salvarArquivo(nome+".pdf", await htmlParaPDF(classe,html), "application/pdf"); }
  catch(err){ console.error(err); toast("Não foi possível gerar o PDF."); }
}
const downloadPDF = r => baixarPDF(fileBase(r),"sheet",sheetHTML(r));
function canvasPDF(jsPDF,canvas){
  const pdf=new jsPDF({unit:"mm",format:"a4",compress:true});
  const pageHpx=Math.round(canvas.width*297/210);
  const cctx=canvas.getContext("2d");
  const margem=Math.round(canvas.width*0.055);
  const corte = (y,avail) => { // procura uma linha toda branca perto do fim da página, para não cortar texto ao meio
    const fim=y+avail; if(fim>=canvas.height) return canvas.height;
    const faixa=Math.min(Math.round(avail*0.25), fim-y-1); const img=cctx.getImageData(0,fim-faixa,canvas.width,faixa).data; const x0=Math.round(canvas.width*0.04), x1=Math.round(canvas.width*0.96);
    for(let r=faixa-1;r>=0;r--){ let branco=true; const base=r*canvas.width*4; for(let x=x0;x<x1;x+=2){ const i=base+x*4; if(img[i]<245||img[i+1]<245||img[i+2]<245){ branco=false; break; } } if(branco) return fim-faixa+r+1; }
    return fim; };
  for(let y=0,p=0,next;y<canvas.height;y=next,p++){
    const avail=p===0?pageHpx:pageHpx-margem*2, dy=p===0?0:margem; next=corte(y,avail); const h=next-y;
    if(h<40 && p>0) break;
    const c=document.createElement("canvas"); c.width=canvas.width; c.height=pageHpx;
    const ctx=c.getContext("2d"); ctx.fillStyle="#fff"; ctx.fillRect(0,0,c.width,c.height); ctx.drawImage(canvas,0,y,canvas.width,h,0,dy,canvas.width,h);
    if(p>0) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg",0.92),"JPEG",0,0,210,297);
  }
  return pdf;
}
async function logoEmbutida(){ // o HTML baixado precisa abrir sozinho: a logo vai dentro do arquivo
  try{ const b=await (await fetch(LOGO_DARK)).blob(); return await new Promise((ok,erro)=>{ const f=new FileReader(); f.onload=()=>ok(f.result); f.onerror=erro; f.readAsDataURL(b); }); }catch{ return LOGO_DARK; } }
async function downloadHTML(r){
  const html=sheetHTML(r).replace(`src="${LOGO_DARK}"`,`src="${await logoEmbutida()}"`);
  const doc=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(fileBase(r))}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Montserrat:wght@400;500;600;700&display=swap">
<style>${folhaCss}
body{margin:0;background:#e9eeec}.sheet{margin:20px auto;box-shadow:0 4px 20px rgba(0,0,0,.12)}
@page{size:A4;margin:0}@media print{body{background:#fff}.sheet{margin:0;box-shadow:none;width:210mm;min-height:297mm}}
</style></head><body><div class="sheet">${html}</div></body></html>`;
  salvarArquivo(fileBase(r)+".html", doc, "text/html;charset=utf-8");
}
$("#btn-pdf").addEventListener("click",()=>downloadPDF(cur));
$("#btn-html").addEventListener("click",()=>downloadHTML(cur));

/* ---------- Histórico ---------- */
function renderHist(){
  const fm=$("#f-mes"), fc=$("#f-cli");
  const comps=[...new Set(relatorios.map(r=>r.competencia).filter(Boolean))].sort().reverse();
  const vm=fm.value, vc=fc.value;
  fm.innerHTML='<option value="">Todas</option>'+comps.map(c=>`<option value="${esc(c)}">${esc(compLabelShort(c))}</option>`).join("");
  const nomes=[...new Set(relatorios.map(r=>r.cliente&&r.cliente.nome).filter(Boolean))].sort();
  fc.innerHTML='<option value="">Todos</option>'+nomes.map(n=>`<option>${esc(n)}</option>`).join("");
  fm.value=comps.includes(vm)?vm:""; fc.value=nomes.includes(vc)?vc:"";
  const fs=$("#f-status").value;
  const list=relatorios.filter(r=>(!fm.value||r.competencia===fm.value)&&(!fc.value||r.cliente.nome===fc.value)&&(!fs||r.status===fs));

  // KPIs do recorte
  const sum=list.reduce((a,r)=>a+(+r.totalValor||0),0), hrs=list.reduce((a,r)=>a+(+r.totalMinutos||0),0);
  const aberto=list.filter(r=>r.status==="emitido").reduce((a,r)=>a+(+r.totalValor||0),0);
  const recorte = fm.value? compLabelShort(fm.value) : "todas as competências";
  $("#kpis").innerHTML=[
    ["Faturado · "+recorte, brl.format(sum)],["Horas", fmtHM(hrs)],["Relatórios", String(list.length)],["A receber", brl.format(aberto)]
  ].map(([l,n])=>`<div class="kpi"><span class="lbl">${esc(l)}</span><div class="n">${esc(n)}</div></div>`).join("");

  const wrap=$("#hist-wrap");
  if(!loaded){ wrap.innerHTML='<div class="empty">Carregando histórico…</div>'; return; }
  if(!relatorios.length){ wrap.innerHTML='<div class="empty"><strong>Nenhum relatório ainda</strong>Cadastre o cliente em Clientes e crie o primeiro relatório do mês.<div style="margin-top:14px"><button class="btn primary" type="button" data-act="novo">+ Novo relatório</button></div></div>'; return; }
  if(!list.length){ wrap.innerHTML='<div class="empty">Nenhum relatório neste filtro.</div>'; return; }
  const groups={}; list.forEach(r=>{ (groups[r.competencia]=groups[r.competencia]||[]).push(r); });
  let html=`<table class="list"><thead><tr><th>Cliente</th><th>Serviço</th><th>Período</th><th class="num">Horas</th><th class="num">Valor</th><th>Situação</th><th class="num">Ações</th></tr></thead><tbody>`;
  Object.keys(groups).sort().reverse().forEach(c=>{
    const g=groups[c]; const tot=g.reduce((a,r)=>a+(+r.totalValor||0),0);
    html+=`<tr class="group"><td colspan="7">${esc(compLabel(c))}<span>${g.length} relatório${g.length>1?"s":""} · ${esc(brl.format(tot))}</span></td></tr>`;
    g.sort((a,b)=>a.cliente.nome.localeCompare(b.cliente.nome)).forEach(r=>{ const lk=lockDe(r.id);
      html+=`<tr><td><b>${esc(r.cliente.nome)}</b></td><td>${esc(r.cliente.servico||"—")}</td><td>${esc(brDate(r.periodoIni))} – ${esc(brDate(r.periodoFim))}</td>
      <td class="num">${esc(r.agenda? r.agenda.length+" dia"+(r.agenda.length===1?"":"s") : r.semanas? r.semanas.length+" semana"+(r.semanas.length===1?"":"s") : fmtHM(+r.totalMinutos||0))}</td><td class="num"><b>${esc(brl.format(+r.totalValor||0))}</b></td>
      <td><span class="chip ${esc(r.status)}">${esc({rascunho:"Rascunho",emitido:"A receber",pago:"Pago"}[r.status]||r.status)}</span>${r.nf&&r.nf.numero?`<div class="hint">NF ${esc(r.nf.numero)}</div>`:""}${margemMes[r.id]?`<div class="hint">Margem: ${esc(compLabelShort(margemMes[r.id]))}${lk.nota?" · <b>fechado</b>":""}</div>`:""}${lk.rep&&!lk.nota?`<div class="hint">Repasse: ${esc(compLabelShort(lk.rep))} · <b>fechado</b></div>`:""}</td>
      <td><div class="row-actions">
        <button class="btn small" type="button" data-act="abrir" data-id="${esc(r.id)}">Abrir</button>
        <button class="btn small" type="button" data-act="fat" data-id="${esc(r.id)}">Faturar</button>
        <button class="btn small ghost" type="button" data-act="pdf" data-id="${esc(r.id)}">PDF</button>
        <button class="btn small ghost" type="button" data-act="dup" data-id="${esc(r.id)}" title="Cria o relatório do mês seguinte com os mesmos dados do cliente">Próximo mês</button>
        ${lk.nota||lk.rep?"":`<button class="btn small ghost danger" type="button" data-act="del" data-id="${esc(r.id)}">Excluir</button>`}
      </div></td></tr>`;
    });
  });
  wrap.innerHTML=html+"</tbody></table>";
}
["#f-mes","#f-cli","#f-status"].forEach(s=>$(s).addEventListener("change",renderHist));
$("#hist-wrap").addEventListener("click",async e=>{
  const b=e.target.closest("[data-act]"); if(!b) return;
  const act=b.dataset.act; const r=relatorios.find(x=>x.id===b.dataset.id);
  if(act==="novo"){ openEditor(blankReport(null)); show("editor"); return; }
  if(!r) return;
  if(act==="abrir"){ openEditor(r); show("editor"); }
  else if(act==="pdf"){ downloadPDF(r); }
  else if(act==="fat"){ fatId=r.id; fatDraft=null; show("faturar"); }
  else if(act==="dup"){
    const n=JSON.parse(JSON.stringify(r)); const M=MODELOS[n.modelo]||MODELOS[MODELO_PADRAO]; const it0=(r.itens||[])[0]||{};
    n.id=null; delete n.criadoEm; n.competencia=nextComp(r.competencia); n.periodoIni=r.periodoFim?addDays(r.periodoFim,1):""; n.periodoFim=todayISO();
    n.emissao=todayISO(); n.vencimento=vencFor(n.competencia,M.vencDia); n.status="rascunho";
    n.itens=[{tipo:it0.tipo||"REMOTO",data:todayISO(),consultor:it0.consultor||"",atividade:"",horas:""}];
    if(isSem(r)){ const [yy,mm]=n.competencia.split("-").map(Number); n.periodoIni=n.competencia+"-01"; n.periodoFim=n.competencia+"-"+pad(daysIn(yy,mm)); n.itens=[]; n.semanas=semanasDe(n.periodoIni,n.periodoFim,modeloDe(r)); n.backlog=JSON.parse(JSON.stringify(r.backlog||[])); n.texto=""; const c=clientes[r.clienteId]; const Mr=modeloDe(r); n.valorContrato = Mr.naoRecorrente ? 0 : ((+Mr.valorMensal)||(c&&+c.valorMensal)||0); }
    if(isSust(r)){ const [yy,mm]=n.competencia.split("-").map(Number); n.periodoIni=n.competencia+"-01"; n.periodoFim=n.competencia+"-"+pad(daysIn(yy,mm)); n.itens=[]; n.agenda=[]; n.saldo={anterior:saldoDe(r).atual, previsto:{}}; const c=clientes[r.clienteId]; if(c&&+c.valorMensal) n.valorContrato=+c.valorMensal; }
    ["nf","repasses","corpoNota","documentos","codigos","emailTexto","notas","pedido"].forEach(k=>delete n[k]);
    openEditor(n); show("editor"); dirty();
  }
  else if(act==="del"){
    if(!podeGravar()) return; { const L=lockDe(r.id), m=L.nota||L.rep; if(m){ toast(lockMsg(m)); renderHist(); return; } }
    if(b.dataset.confirm!=="1"){ b.dataset.confirm="1"; b.textContent="Confirmar"; setTimeout(()=>{ if(b.isConnected){ b.dataset.confirm=""; b.textContent="Excluir"; } },4000); return; }
    try{ await db.doc("relatorios/"+r.id).delete(); toast("Relatório excluído"); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); }
  }
});
$("#btn-novo-hist").addEventListener("click",()=>{ openEditor(blankReport(null)); show("editor"); });

/* ---------- Faturamento (copiar e colar) ---------- */
let fatId=null, fatDraft=null, fatTom=null;
function parcelaContrato(comp,c){ // contrato com parcelas mensais: 1ª parcela = competência de início
  const ini=c&&c.contratoInicio, tot=c&&+c.contratoParcelas; if(!ini||!comp) return {parcela:"", parcelas_total:tot?pad(tot):""};
  const [y0,m0]=ini.split("-").map(Number), [y,m]=comp.split("-").map(Number); const n=(y-y0)*12+(m-m0)+1;
  return {parcela:pad(Math.max(n,0)), parcelas_total:tot?pad(tot):""}; }
const pctTxt = p => num2.format(p).replace(",00","")+"%";
function fillTpl(tpl,r){
  const c=clientes[r.clienteId]||{}; const t={min:+r.totalMinutos||calc(r).min, val:+r.totalValor||calc(r).val};
  const ps=parcelasDe(r,c);
  const map={competencia:compLabel(r.competencia), periodo:brDate(r.periodoIni)+" a "+brDate(r.periodoFim), inicio:brDate(r.periodoIni), fim:brDate(r.periodoFim),
    vencimento: ps.length? ps.map(p=>brDate(p.data)+" ("+pctTxt(p.pct)+")").join(" e ") : brDate(r.vencimento),
    vencimentos: ps.length? ps.map(p=>"Vencimento "+pad(p.n)+": "+brDate(p.data)+" - "+pctTxt(p.pct)).join("\n") : "Vencimento: "+brDate(r.vencimento),
    mes_ref:(r.competencia||"").split("-").reverse().join("/"), pedido:r.pedido||"", ...parcelaContrato(r.competencia,c),
    horas:fmtHM(t.min)+"h", valor:brl.format(t.val), servico:r.cliente.servico||c.servico||"", cliente:c.razaoSocial||r.cliente.nome||""};
  return String(tpl||"").replace(/\{(\w+)\}/g,(m,k)=>k in map?map[k]:m);
}
function calcRepasses(r){
  const by={};
  if(isSem(r)) return [];
  if(isSust(r)){ (r.agenda||[]).forEach(a=>{ const k=(a.consultor||"").trim()||"—"; by[k]=(by[k]||0)+1; });
    return Object.entries(by).map(([consultor,dias])=>({consultor, minutos:0, dias, valor:0, pago:false, dataPagamento:""})); }
  (r.itens||[]).forEach(it=>{ const k=(it.consultor||"").trim()||"—"; by[k]=(by[k]||0)+parseHoras(it.horas); });
  return Object.entries(by).map(([consultor,min])=>({consultor, minutos:min, valor:Math.round(min/60*repasseDe(r,consultor)*100)/100, pago:false, dataPagamento:""}));
}
function montarEmail(r,c,d){
  const nome=(r.cliente.contato||c.contato||"").trim().split(/\s+/)[0]||"";
  const contato=nome? nome.charAt(0).toUpperCase()+nome.slice(1).toLowerCase() : "";
  const item=(modeloDe(r).emailItem||"").trim()||String(d.corpoNota||"").split("\n")[0].replace(/[.\s]+$/,"");
  const ps=parcelasDe(r,c);
  const map={contato, competencia:compLabel(r.competencia), item, periodo_ate:brDate(r.periodoIni)+" até "+brDate(r.periodoFim),
    vencimento: ps.length? ps.map(p=>brDate(p.data)+" ("+pctTxt(p.pct)+")").join(" e ") : brDate((d.nf&&d.nf.previsao)||r.vencimento), documentos:String(d.documentos||"").trim(),
    item_maiusc:item.toUpperCase(), mes_ref:(r.competencia||"").split("-").reverse().join("/"), pedido:r.pedido||"", valor:brl.format(+r.totalValor||calc(r).val), data_nf:brDate(d.nf&&d.nf.emissao)||"",
    os: (()=>{ const ws=(r.semanas||[]).filter(w=>w.os); if(ws.length!==1) return ""; const M=modeloDe(r); const o=String(ws[0].os).replace(/^#/,""); return "(#"+o+" - "+(ws[0].descricao||M.semDescricao||"")+")"; })()};
  let tpl=String(c.emailModelo!=null?c.emailModelo:EMAIL_PADRAO);
  if(!map.os) tpl=tpl.split("\n").filter(l=>l.replace(/\*/g,"").trim()!=="{os}").join("\n"); // sem O.S. única, a linha some
  return tpl.replace(/\{(\w+)\}/g,(m,k)=>k in map?map[k]:m);
}
function fatSelect(){
  const sel=$("#fat-rel"); const list=[...relatorios].sort((a,b)=>(b.competencia||"").localeCompare(a.competencia||"")||a.cliente.nome.localeCompare(b.cliente.nome));
  sel.innerHTML=list.length?list.map(r=>`<option value="${esc(r.id)}">${esc(compLabelShort(r.competencia))} · ${esc(r.cliente.nome)}</option>`).join(""):'<option value="">Nenhum relatório salvo</option>';
  if(!fatId||!relatorios.some(r=>r.id===fatId)) fatId=list[0]?list[0].id:null;
  sel.value=fatId||"";
}
function renderFat(force){
  fatSelect();
  const box=$("#fat-body"); const r=relatorios.find(x=>x.id===fatId);
  if(!loaded){ box.innerHTML='<div class="card empty">Carregando…</div>'; return; }
  if(!r){ box.innerHTML='<div class="card empty"><strong>Nenhum relatório salvo</strong>Monte e salve o relatório do mês em Novo relatório. Depois volte aqui para faturar.</div>'; return; }
  const ns=notasDe(r); if(!ns.some(n=>n.tid===fatTom)) fatTom=ns[0].tid;
  if(force!==true && fatDraft && fatDraft.id===r.id && fatDraft.tid===fatTom && fatDraft.lkKey===lockKey(lockDe(r.id)) && $("#fat-numero")) return; // não apaga o que está sendo digitado
  const nota=ns.find(n=>n.tid===fatTom); const principal=fatTom===r.clienteId;
  const c=clientes[fatTom]||{};
  const src= principal? r : ((r.notas||{})[fatTom]||{});
  const rv={...r, clienteId:fatTom, totalValor:nota.val, totalMinutos:nota.min, cliente:{...r.cliente, contato:principal?r.cliente.contato:(c.contato||""), servico:r.cliente.servico}};
  const lk=lockDe(r.id);
  fatDraft={ id:r.id, tid:fatTom, principal, rv, lk, lkKey:lockKey(lk), nf:{numero:"",emissao:"",previsao:r.vencimento||"",pagamento:"",...(src.nf||{})}, status:r.status||"rascunho",
    corpoNota: src.corpoNota!=null? src.corpoNota : comRodape(fillTpl(c.corpoNota!=null?c.corpoNota:CORPO_PADRAO, rv)),
    documentos: src.documentos!=null? src.documentos : (c.documentos!=null?c.documentos:DOCS_PADRAO),
    repasses: r.repasses? JSON.parse(JSON.stringify(r.repasses)) : calcRepasses(r),
    codigos: src.codigos? {...src.codigos} : {trib:c.codTribNacional||c.codigoServico||"", nbs:c.codNBS||""} };
  fatDraft.emailTexto = src.emailTexto!=null? src.emailTexto : montarEmail(rv,c,fatDraft);
  fatDraft.assunto = EMAIL_ASSUNTO.replace("{mmaaaa}", r.competencia? r.competencia.slice(5,7)+"/"+r.competencia.slice(0,4) : "");
  const val=nota.val;
  const row=(lab,v,key)=>`<div class="copy-row"><span class="lbl">${esc(lab)}</span><span class="v ${v?"":"none"}">${esc(v||"Preencha no cadastro do cliente")}</span>${v?`<button class="btn small" type="button" data-copy="${esc(key)}">Copiar</button>`:"<span></span>"}</div>`;
  const vals={tomador:c.razaoSocial||c.nome||r.cliente.nome, cnpj:c.cnpj||"", valor:num2.format(val), comp:compLabel(r.competencia), venc:brDate(r.vencimento)};
  const ps=parcelasDe(rv,c);
  ps.forEach(p=>{ vals["p"+p.n]=brDate(p.data)+" - "+num2.format(p.valor); });
  fatDraft.vals=vals;
  const tabs = ns.length>1 ? `<div class="nota-tabs" role="tablist">${ns.map((n,i)=>`<button type="button" role="tab" class="nota-tab" data-tom="${esc(n.tid)}" aria-selected="${n.tid===fatTom}"><span class="lbl">Nota ${i+1} de ${ns.length}</span><b>${esc((clientes[n.tid]||{}).nome||"Empresa sem cadastro")}</b><small>${esc(n.secoes.join(" + "))} · ${esc(brl.format(n.val))}</small></button>`).join("")}</div>` : "";
  const aviso = lk.nota? `<div class="lock-note"><b>Fechado em ${esc(compLabel(lk.nota))}.</b> Só a previsão, a data de pagamento e a situação podem ser atualizadas. Para alterar o resto, reabra o mês em <a href="#" data-ir="fechamentos">Fechamentos</a>.</div>`
    : lk.rep? `<div class="lock-note"><b>Repasse fechado em ${esc(compLabel(lk.rep))}.</b> A nota ainda pode ser faturada. Para alterar os repasses já fechados, reabra o mês em <a href="#" data-ir="fechamentos">Fechamentos</a>.</div>` : "";
  box.innerHTML=aviso+tabs+`
  <div class="fat-sum"><span><span class="lbl">${ns.length>1?"Tomador desta nota":"Cliente"}</span><br><b>${esc(c.nome||r.cliente.nome)}</b></span><span><span class="lbl">Competência</span><br><b>${esc(compLabel(r.competencia))}</b></span>
    <span><span class="lbl">${r.agenda?"Dias":r.semanas?"Semanas":"Horas"}</span><br><b>${esc(r.agenda? String(r.agenda.length) : r.semanas? String(r.semanas.length) : fmtHM(nota.min))}</b></span><span><span class="lbl">Valor da nota</span><br><b>${esc(brl.format(val))}</b></span>
    <span style="margin-left:auto" class="actions"><button class="btn small ghost" type="button" id="fat-open">Abrir relatório</button><button class="btn small ghost" type="button" id="fat-pdf">Baixar PDF do relatório</button></span></div>
  <div class="fat">
    <div class="card">
      <h3>Para emitir a nota</h3>
      <div class="copy-list">
        ${row("Tomador",vals.tomador,"tomador")}
        ${row("CNPJ",vals.cnpj,"cnpj")}
        <div class="copy-row"><label class="lbl" for="fat-trib">Cód. Tributação Nacional</label><input id="fat-trib" value="${esc(fatDraft.codigos.trib)}" placeholder="Padrão do cadastro"><button class="btn small" type="button" data-copy="trib">Copiar</button></div>
        <div class="copy-row"><label class="lbl" for="fat-nbs">Código NBS</label><input id="fat-nbs" value="${esc(fatDraft.codigos.nbs)}" placeholder="Padrão do cadastro"><button class="btn small" type="button" data-copy="nbs">Copiar</button></div>
        ${row("Valor (R$)",vals.valor,"valor")}
        ${row("Competência",vals.comp,"comp")}
        ${ps.length? ps.map(p=>row("Vencimento "+pad(p.n)+" ("+pctTxt(p.pct)+")", brDate(p.data)+" · "+brl.format(p.valor), "p"+p.n)).join("") : row("Vencimento",vals.venc,"venc")}
        <div class="copy-row"><label class="lbl" for="fat-corpo">Corpo da nota</label><textarea id="fat-corpo">${esc(fatDraft.corpoNota)}</textarea><button class="btn small" type="button" data-copy="corpo">Copiar</button></div>
        <div class="copy-row"><label class="lbl" for="fat-docs">Documentos para anexar</label><textarea id="fat-docs" style="min-height:60px">${esc(fatDraft.documentos)}</textarea><span></span></div>
        <div class="copy-row"><span class="lbl">Prazo de emissão</span><span class="v ${c.prazoEmissao?"":"none"}">${esc(c.prazoEmissao||"Não informado no cadastro")}</span><span></span></div>
      </div>
      <div class="actions" style="margin-top:10px"><button class="btn small ghost" type="button" id="fat-corpo-reset">Refazer o corpo a partir do cadastro</button></div>
      <p class="hint" style="margin:8px 0 0">Os códigos vêm do padrão do cadastro. Se este faturamento usa outro serviço, troque aqui: a troca vale só para este mês.</p>
    </div>
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
      <div class="card">
        <h3>Controle da nota</h3>
        <div class="grid">
          <div class="field"><label for="fat-numero">Nº da nota</label><input id="fat-numero" inputmode="numeric" value="${esc(fatDraft.nf.numero)}"></div>
          <div class="field"><label for="fat-emissao">Emissão da nota</label><input type="date" id="fat-emissao" value="${esc(fatDraft.nf.emissao)}"></div>
          <div class="field"><label for="fat-previsao">Previsão de pagamento</label><input type="date" id="fat-previsao" value="${esc(fatDraft.nf.previsao)}"></div>
          <div class="field"><label for="fat-pagamento">Pago em</label><input type="date" id="fat-pagamento" value="${esc(fatDraft.nf.pagamento)}"></div>
          <div class="field"><label for="fat-status">Situação</label><select id="fat-status"><option value="rascunho">Rascunho</option><option value="emitido">Emitido (a receber)</option><option value="pago">Pago</option></select></div>
          <div class="field"><span class="lbl">Contrato</span><span style="padding:9px 0">${esc(c.contrato||"—")}</span></div>
        </div>
      </div>
      <div class="card">
        <h3>Repasses</h3>
        <div style="overflow-x:auto"><table class="rep-tbl"><thead><tr><th>Consultor</th><th>Horas</th><th>Valor (R$)</th><th colspan="2">Pagamento ao consultor</th><th></th></tr></thead>
          <tbody id="rep-body"></tbody><tfoot><tr><td>Total</td><td id="rep-h"></td><td id="rep-v"></td><td colspan="3"></td></tr></tfoot></table></div>
        <div class="actions" style="margin-top:10px">
          <button class="btn small" type="button" id="rep-add">+ Repasse</button>
          <button class="btn small ghost" type="button" id="rep-calc" title="Horas de cada consultor × repasse por hora do cadastro">Recalcular pelo relatório</button>
        </div>
        <p class="hint" style="margin:8px 0 0">Cálculo: horas de cada consultor × o repasse por hora dele (o do cadastro do cliente, se houver; senão o de Clientes › Consultores).${fatDraft.repasses.some(p=>p.consultor&&!repasseDe(r,p.consultor))?" Há consultor sem repasse cadastrado.":""}</p>
      </div>
      <div class="card">
        <h3>E-mail para o cliente</h3>
        <div class="copy-list">
          <div class="copy-row"><span class="lbl">Assunto</span><span class="v" id="fat-assunto">${esc(fatDraft.assunto)}</span><button class="btn small" type="button" data-copy="assunto">Copiar</button></div>
          <div class="copy-row"><span class="lbl">Para</span><span class="v ${c.emailContato?"":"none"}">${esc(c.emailContato||"E-mail do contato não informado no cadastro")}${c.emailContato&&c.contato?`<br><span class="hint">${esc(c.contato)}</span>`:""}</span>${c.emailContato?'<button class="btn small" type="button" data-copy="para">Copiar</button>':"<span></span>"}</div>
          <div class="copy-row stack"><span class="lbl">Como vai ficar</span><div class="email-prev" id="fat-email-prev">${emailHTML(fatDraft.emailTexto)}</div><button class="btn small primary" type="button" data-copy="email">Copiar com formatação</button></div>
          <details class="copy-row" style="display:block"><summary class="hint" style="cursor:pointer">Editar o texto deste mês</summary>
            <textarea id="fat-email" style="min-height:280px;margin-top:8px">${esc(fatDraft.emailTexto)}</textarea>
            <span class="hint">Use **texto** para negrito e [texto](https://endereço) para link. Linhas depois de "Documentos Anexos:" viram lista.</span></details>
        </div>
        <div class="actions" style="margin-top:10px"><button class="btn small ghost" type="button" id="fat-email-reset">Refazer o e-mail a partir do cadastro</button></div>
      </div>
      <div class="actions"><button class="btn primary" type="button" id="fat-save">Salvar faturamento</button><span class="status-msg" id="fat-state"></span></div>
    </div>
  </div>`;
  $("#fat-status").value=fatDraft.status;
  renderRep(); lockFat();
}
function lockFat(){ // deixa o faturamento fechado só para leitura; copiar, baixar e registrar pagamento continuam
  const L=fatDraft.lk; if(!L.nota){ if(L.rep) $("#rep-calc").hidden=true; return; }
  $$("#fat-body input,#fat-body textarea").forEach(el=>{ if(["fat-previsao","fat-pagamento"].includes(el.id)) return; el.readOnly=true; el.dataset.lk="1"; });
  ["rep-add","rep-calc","fat-corpo-reset","fat-email-reset"].forEach(id=>{ $("#"+id).hidden=true; });
  if(fatDraft.status!=="rascunho") $('#fat-status option[value="rascunho"]').disabled=true;
  $("#fat-save").textContent="Salvar pagamento";
}
function renderRep(){
  const tb=$("#rep-body"); if(!tb) return; const fx=i=>fatDraft.lk.nota||i<=fatDraft.lk.repMax;
  tb.innerHTML=fatDraft.repasses.length? fatDraft.repasses.map((p,i)=>`<tr data-i="${i}">
    <td><input data-rk="consultor" aria-label="Consultor" ${fx(i)?'readonly data-lk="1"':""} value="${esc(p.consultor)}"></td>
    <td style="white-space:nowrap">${esc(p.dias!=null? p.dias+" dia"+(p.dias===1?"":"s") : fmtHM(+p.minutos||0))}</td>
    <td><input data-rk="valor" aria-label="Valor do repasse" ${fx(i)?'readonly data-lk="1"':""} inputmode="decimal" value="${esc(num2.format(+p.valor||0))}" style="max-width:110px"></td>
    <td colspan="2">${repSitHTML(p)} <a href="#" data-ir="repasses" class="hint">baixa em Repasses</a></td>
    <td>${fx(i)?"":'<button type="button" class="icon-btn" data-rdel aria-label="Remover repasse">×</button>'}</td></tr>`).join("")
    : '<tr><td colspan="6" class="hint">Nenhum repasse neste faturamento.</td></tr>';
  repTotals();
}
function repTotals(){ $("#rep-h").textContent=fmtHM(fatDraft.repasses.reduce((a,p)=>a+(+p.minutos||0),0)); $("#rep-v").textContent=brl.format(fatDraft.repasses.reduce((a,p)=>a+(+p.valor||0),0)); }
$("#fat-rel").addEventListener("change",e=>{ fatId=e.target.value; fatDraft=null; fatTom=null; renderFat(true); });
const fatPend = () => { $("#fat-state").textContent="Alterações não salvas"; };
$("#fat-body").addEventListener("input",e=>{
  const t=e.target; if(!fatDraft) return;
  if(t.id==="fat-corpo") fatDraft.corpoNota=t.value;
  else if(t.id==="fat-trib") fatDraft.codigos.trib=t.value;
  else if(t.id==="fat-email"){ fatDraft.emailTexto=t.value; $("#fat-email-prev").innerHTML=emailHTML(t.value); }
  else if(t.id==="fat-nbs") fatDraft.codigos.nbs=t.value;
  else if(t.id==="fat-docs") fatDraft.documentos=t.value;
  else if(["fat-numero","fat-emissao","fat-previsao","fat-pagamento"].includes(t.id)) fatDraft.nf[t.id.slice(4)]=t.value;
  else if(t.id==="fat-status") fatDraft.status=t.value;
  else if(t.dataset.rk){ const p=fatDraft.repasses[+t.closest("tr").dataset.i]; const k=t.dataset.rk;
    if(k==="valor"){ p.valor=parseMoney(t.value); repTotals(); } else p[k]=t.value; }
  if(t.id==="fat-pagamento" && t.value && fatDraft.status!=="pago"){ fatDraft.status="pago"; $("#fat-status").value="pago"; }
  if(t.id==="fat-numero" && t.value && fatDraft.status==="rascunho"){ fatDraft.status="emitido"; $("#fat-status").value="emitido"; }
  fatPend();
});
function flash(btn){ const o=btn.textContent; btn.classList.add("copied"); btn.textContent="Copiado"; setTimeout(()=>{ btn.classList.remove("copied"); btn.textContent=o; },1600); }
async function copyRich(btn,txt){
  const html=emailHTML(txt), plain=emailPlain(txt);
  try{
    await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([html],{type:"text/html"}),"text/plain":new Blob([plain],{type:"text/plain"})})]);
    flash(btn); return;
  }catch{ /* tenta a reserva abaixo */ }
  // reserva: copia uma versão selecionada na página (mantém negrito, link e lista)
  const el=document.createElement("div"); el.style.cssText="position:fixed;left:-10000px;top:0;background:#fff"; el.innerHTML=html; document.body.appendChild(el);
  let ok=false;
  try{ const sel=getSelection(); const rg=document.createRange(); rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg); ok=document.execCommand("copy"); sel.removeAllRanges(); }catch{ /* sem suporte */ }
  el.remove();
  if(ok) flash(btn); else toast("Selecione o texto da pré-visualização e copie com Ctrl+C.");
}
async function copyText(btn,text){
  try{ await navigator.clipboard.writeText(text); flash(btn); }
  catch{ toast("Selecione o texto e copie com Ctrl+C."); }
}
$("#fat-body").addEventListener("click",async e=>{
  const tab=e.target.closest("[data-tom]"); if(tab){ fatTom=tab.dataset.tom; fatDraft=null; renderFat(true); return; }
  const t=e.target; const r=relatorios.find(x=>x.id===fatId); if(!r||!fatDraft) return;
  if(t.dataset.copy){ const k=t.dataset.copy; if(t.classList.contains("copied")) return; if(k==="email"){ copyRich(t, fatDraft.emailTexto); return; }
    copyText(t, k==="para"?((clientes[fatDraft.tid]||{}).emailContato||""):k==="assunto"?fatDraft.assunto:k==="corpo"?fatDraft.corpoNota:(k==="trib"||k==="nbs")?fatDraft.codigos[k]:fatDraft.vals[k]); return; }
  if(t.id==="fat-open"){ openEditor(r); show("editor"); return; }
  if(t.id==="fat-pdf"){ downloadPDF(r); return; }
  if(t.id==="fat-email-reset"){ const c=clientes[fatDraft.tid]||{}; fatDraft.emailTexto=montarEmail(fatDraft.rv,c,fatDraft); $("#fat-email").value=fatDraft.emailTexto; $("#fat-email-prev").innerHTML=emailHTML(fatDraft.emailTexto); fatPend(); return; }
  if(t.id==="fat-corpo-reset"){ const c=clientes[fatDraft.tid]||{}; fatDraft.corpoNota=comRodape(fillTpl(c.corpoNota!=null?c.corpoNota:CORPO_PADRAO,fatDraft.rv)); $("#fat-corpo").value=fatDraft.corpoNota; fatPend(); return; }
  if(t.id==="rep-add"){ fatDraft.repasses.push({consultor:"",minutos:0,valor:0,pago:false,dataPagamento:""}); renderRep(); return; }
  if(t.id==="rep-calc"){ const old=fatDraft.repasses; fatDraft.repasses=calcRepasses(r).map(n=>{ const o=old.find(x=>x.consultor===n.consultor); return o?{...n,pago:o.pago,dataPagamento:o.dataPagamento}:n; }); renderRep(); fatPend(); return; }
  if(t.closest("[data-rdel]")){ fatDraft.repasses.splice(+t.closest("tr").dataset.i,1); renderRep(); fatPend(); return; }
  if(t.id==="fat-save"){
    if(!db){ toast("Indisponível no momento."); return; }
    if(!podeGravar()) return;
    const lk=lockDe(r.id); if(lockKey(lk)!==fatDraft.lkKey){ toast("O fechamento deste mês mudou. Confira e salve de novo."); renderFat(true); return; }
    t.disabled=true;
    if(lk.nota){ // mês fechado: grava só previsão, pagamento e situação
      const pg={previsao:fatDraft.nf.previsao||"",pagamento:fatDraft.nf.pagamento||""}, base=fatDraft.principal?r:((r.notas||{})[fatDraft.tid]||{}), nf={...(base.nf||{}),...pg};
      const upd={ ...(fatDraft.principal?{nf}:{notas:{...(r.notas||{}),[fatDraft.tid]:{...base,nf}}}), status:fatDraft.status, atualizadoEm:new Date().toISOString() };
      try{ await db.doc("relatorios/"+r.id).update(upd); $("#fat-state").textContent="Salvo"; toast("Pagamento salvo"); }catch(err){ toast(erroMsg(err,"Não foi possível salvar. Tente de novo.")); }
      t.disabled=false; return; }
    // a baixa é dada na aba Repasses: preserva o que está gravado
    fatDraft.repasses=fatDraft.repasses.map((p,i)=>{ const lr=r.repasses||[]; const o=(lr[i]&&lr[i].consultor===p.consultor)?lr[i]:lr.find(x=>x.consultor===p.consultor); return o?{...p, pago:!!o.pago, dataPagamento:o.dataPagamento||"", ...(o.dataPrevista?{dataPrevista:o.dataPrevista}:{}), ...(o.fechamentoExterno?{fechamentoExterno:o.fechamentoExterno}:{})}:p; });
    if(lk.rep) fatDraft.repasses=[...JSON.parse(JSON.stringify((r.repasses||[]).slice(0,lk.repMax+1))), ...fatDraft.repasses.slice(lk.repMax+1)];
    const notaDados={ nf:fatDraft.nf, corpoNota:fatDraft.corpoNota, documentos:fatDraft.documentos, codigos:fatDraft.codigos, emailTexto:fatDraft.emailTexto };
    const upd = fatDraft.principal ? {...notaDados} : { notas:{ ...(r.notas||{}), [fatDraft.tid]: notaDados } };
    Object.assign(upd,{ status:fatDraft.status, repasses:fatDraft.repasses, atualizadoEm:new Date().toISOString() });
    try{ await db.doc("relatorios/"+r.id).update(upd); $("#fat-state").textContent="Salvo"; toast("Faturamento salvo"); }
    catch(err){ toast(erroMsg(err,"Não foi possível salvar. Tente de novo.")); }
    t.disabled=false;
  }
});
$("#btn-go-fat").addEventListener("click",()=>{ if(!cur.id){ toast("Salve o relatório antes de faturar."); return; } fatId=cur.id; fatDraft=null; show("faturar"); });

/* ---------- Consultores (repasse por hora) ---------- */
let consultores={};
const consKey = n => slug(n).toLowerCase().slice(0,60);
const taxaRepasse = n => { const c=consultores[consKey(n)]; return c? (+c.repasseHora||0) : 0; };
const repasseDe = (r,n) => { const t=taxaCliCons(clientes[r&&r.clienteId],n); return (t&&+t.repasse)? +t.repasse : taxaRepasse(n); }; // cliente > cadastro geral
function renderConsultores(){
  const box=$("#cons-list"); const list=Object.values(consultores).sort((a,b)=>a.nome.localeCompare(b.nome));
  box.innerHTML=list.length? list.map(c=>`<div class="cons-row"><span><b>${esc(c.nome)}</b> · ${esc(brl.format(+c.repasseHora||0))}/h${c.diaRepasse?" · repasse dia "+esc(c.diaRepasse):""}</span><span class="actions"><button class="btn small ghost" type="button" data-cedit="${esc(c.id)}">Editar</button><button class="btn small ghost danger" type="button" data-cdel="${esc(c.id)}">Excluir</button></span></div>`).join("")
    : '<p class="hint" style="margin:0">Nenhum consultor cadastrado ainda.</p>';
}
function confirmar2(b, texto, volta){ // exclusão em dois cliques, como no painel original
  if(b.dataset.confirm==="1") return true;
  b.dataset.confirm="1"; b.textContent=texto; setTimeout(()=>{ if(b.isConnected){ b.dataset.confirm=""; b.textContent=volta; } },4000); return false; }
$("#cons-form").addEventListener("submit",async e=>{
  e.preventDefault(); if(!db){ toast("Indisponível no momento."); return; }
  const nome=$("#cons-nome").value.trim().toUpperCase(); if(!consKey(nome)) return;
  try{ await db.doc("consultores/"+consKey(nome)).set({nome, repasseHora:parseMoney($("#cons-taxa").value), diaRepasse:Math.min(31,Math.max(0,parseInt($("#cons-dia").value,10)||0))||null, atualizadoEm:new Date().toISOString()});
    $("#cons-nome").value=""; $("#cons-taxa").value=""; $("#cons-dia").value=""; toast("Consultor salvo"); }catch(err){ toast(erroMsg(err,"Não foi possível salvar.")); }
});
$("#cons-list").addEventListener("click",async e=>{
  const ed=e.target.closest("[data-cedit]"), del=e.target.closest("[data-cdel]");
  if(ed){ const c=consultores[ed.dataset.cedit]; $("#cons-nome").value=c.nome; $("#cons-taxa").value=num2.format(+c.repasseHora||0); $("#cons-dia").value=c.diaRepasse||""; $("#cons-taxa").focus(); }
  if(del){ if(!confirmar2(del,"Confirmar","Excluir")) return;
    try{ await db.doc("consultores/"+del.dataset.cdel).delete(); toast("Consultor excluído"); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); } }
});

/* ---------- Repasses ---------- */
const rpSel=new Set(); let rpPend=false;
function prevRepasse(r,p){
  if(p.dataPrevista) return p.dataPrevista;
  const c=consultores[consKey(p.consultor||"")]; const dia=c&&+c.diaRepasse; if(!dia||!r.competencia) return "";
  const [y,m]=nextComp(r.competencia).split("-").map(Number);
  return y+"-"+pad(m)+"-"+pad(Math.min(dia,daysIn(y,m)));
}
function repSit(p,prev){ return p.pago?"pago":(prev&&prev<todayISO()?"vencido":"aberto"); }
function repSitHTML(p,prev){ const s=repSit(p,prev); return s==="pago"?`<span class="chip pago">Pago${p.dataPagamento?" "+esc(brDate(p.dataPagamento)):""}</span>`:s==="vencido"?'<span class="chip vencido">Vencido</span>':'<span class="chip emitido">A pagar</span>'; }
function linhasRepasse(){
  const out=[];
  relatorios.forEach(r=>(r.repasses||[]).forEach((p,i)=>{ if(!(+p.valor)&&!p.consultor) return;
    const prev=prevRepasse(r,p); out.push({r,p,i,prev,sit:repSit(p,prev),key:r.id+"|"+i, cons:(p.consultor||"").trim()||"(sem consultor)"}); }));
  return out;
}
const nRep = n => n+" repasse"+(n===1?"":"s");
function renderRepasses(){
  const wrap=$("#rp-wrap");
  const ae=root.activeElement; if(ae && ae.matches("#rp-wrap [data-rpprev]")){ rpPend=true; return; } // não redesenha enquanto digita a data
  const all=linhasRepasse();
  const fc=$("#rp-cons"), fm=$("#rp-mes"); const vc=fc.value, vm=fm.value;
  const conss=[...new Set(all.map(x=>x.cons))].sort(); const comps=[...new Set(all.map(x=>x.r.competencia).filter(Boolean))].sort().reverse();
  fc.innerHTML='<option value="">Todos</option>'+conss.map(c=>`<option>${esc(c)}</option>`).join(""); fc.value=conss.includes(vc)?vc:"";
  fm.innerHTML='<option value="">Todas</option>'+comps.map(c=>`<option value="${esc(c)}">${esc(compLabelShort(c))}</option>`).join(""); fm.value=comps.includes(vm)?vm:"";
  const sit=$("#rp-sit").value, ate=$("#rp-ate").value;
  const base=all.filter(x=>(!fc.value||x.cons===fc.value)&&(!fm.value||x.r.competencia===fm.value));
  const list=base.filter(x=>(!sit||(sit==="abertos"?x.sit!=="pago":sit==="vencidos"?x.sit==="vencido":x.sit==="pago"))&&(!ate||(x.prev&&x.prev<=ate)||(x.sit==="pago"&&(x.p.dataPagamento||"")<=ate)));
  const soma=a=>a.reduce((s,x)=>s+(+x.p.valor||0),0);
  const ab=base.filter(x=>x.sit!=="pago"), ven=base.filter(x=>x.sit==="vencido"), pg=base.filter(x=>x.sit==="pago");
  $("#rp-kpis").innerHTML=[["A pagar",ab],["Vencidos",ven],["Pagos",pg]]
    .map(([l,a])=>`<div class="kpi"><span class="lbl">${esc(l)}</span><div class="n">${esc(brl.format(soma(a)))}</div><div class="hint">${esc(nRep(a.length))}</div></div>`).join("");
  [...rpSel].forEach(k=>{ if(!list.some(x=>x.key===k&&x.sit!=="pago")) rpSel.delete(k); });
  if(!loaded){ wrap.innerHTML='<div class="empty">Carregando…</div>'; rpBulk(); return; }
  if(!list.length){ wrap.innerHTML='<div class="empty">'+(all.length?"Nenhum repasse neste filtro.":"<strong>Nenhum repasse ainda</strong>Os repasses aparecem aqui quando são lançados no Faturamento de cada relatório.")+'</div>'; rpBulk(); return; }
  const groups={}; list.forEach(x=>(groups[x.cons]=groups[x.cons]||[]).push(x));
  let html='<table class="list"><thead><tr><th class="ck"><input type="checkbox" id="rp-all" aria-label="Selecionar todos a pagar"></th><th>Competência</th><th>Cliente · serviço</th><th>NF</th><th class="num">Horas</th><th class="num">Valor</th><th>Previsto</th><th>Situação</th><th class="num">Ações</th></tr></thead><tbody>';
  Object.keys(groups).sort().forEach(c=>{ const g=groups[c].sort((a,b)=>(a.prev||"9").localeCompare(b.prev||"9")||(a.r.competencia||"").localeCompare(b.r.competencia||""));
    const abg=g.filter(x=>x.sit!=="pago");
    html+=`<tr class="group"><td colspan="9">${esc(c)}<span>${nRep(g.length)}${abg.length?" · a pagar "+esc(brl.format(soma(abg))):""}</span></td></tr>`;
    g.forEach(x=>{ const {r,p}=x;
      html+=`<tr data-key="${esc(x.key)}"><td class="ck">${x.sit!=="pago"?`<input type="checkbox" data-rpsel aria-label="Selecionar" ${rpSel.has(x.key)?"checked":""}>`:""}</td>
      <td>${esc(compLabelShort(r.competencia))}</td><td><b>${esc(r.cliente.nome)}</b><div class="hint">${esc(r.cliente.servico||"")}</div></td>
      <td>${esc(r.nf&&r.nf.numero||"—")}</td><td class="num">${esc(p.dias!=null? p.dias+" dia"+(p.dias===1?"":"s") : (+p.minutos? fmtHM(+p.minutos):"—"))}</td>
      <td class="num"><b>${esc(brl.format(+p.valor||0))}</b></td>
      <td>${x.sit==="pago"? esc(brDate(x.prev)) : `<input type="date" data-rpprev aria-label="Data prevista" value="${esc(x.prev)}">`}</td>
      <td>${repSitHTML(p,x.prev)}</td>
      <td><div class="row-actions">${x.sit==="pago"?'<button class="btn small ghost" type="button" data-rpundo>Desfazer baixa</button>':'<button class="btn small" type="button" data-rppay>Dar baixa hoje</button>'}</div></td></tr>`; });
  });
  wrap.innerHTML=html+"</tbody></table>"; const abertas=list.filter(x=>x.sit!=="pago"); const ckAll=$("#rp-all"); ckAll.checked=abertas.length>0&&abertas.every(x=>rpSel.has(x.key)); ckAll.disabled=!abertas.length; rpBulk();
}
function rpBulk(){ const n=rpSel.size; $("#rp-bulk").hidden=!n; if(!n) return;
  const tot=linhasRepasse().filter(x=>rpSel.has(x.key)).reduce((s,x)=>s+(+x.p.valor||0),0);
  $("#rp-selinfo").textContent=n+" selecionado"+(n>1?"s":"")+" · "+brl.format(tot); if(!$("#rp-data").value) $("#rp-data").value=todayISO(); }
async function gravarRepasses(mudancas){ // mudancas: [{key, patch}] — mexe só nos campos de pagamento
  if(!db){ toast("Indisponível no momento."); return false; }
  const porRel={}; mudancas.forEach(m=>{ const [rid,i]=m.key.split("|"); (porRel[rid]=porRel[rid]||[]).push({i:+i,patch:m.patch}); });
  try{
    for(const [rid,ms] of Object.entries(porRel)){
      const r=relatorios.find(x=>x.id===rid); if(!r) continue;
      const reps=JSON.parse(JSON.stringify(r.repasses||[]));
      ms.forEach(m=>{ if(reps[m.i]) Object.assign(reps[m.i],m.patch); });
      await db.doc("relatorios/"+rid).update({repasses:reps});
    }
    return true;
  }catch(err){ toast(erroMsg(err,"Não foi possível salvar. Tente de novo.")); return false; }
}
["#rp-cons","#rp-mes","#rp-sit","#rp-ate"].forEach(s=>$(s).addEventListener("change",renderRepasses));
$("#rp-wrap").addEventListener("change",e=>{
  const t=e.target; if(t.id==="rp-all"){ rpTodos(t.checked); return; }
  const tr=t.closest("tr[data-key]"); if(!tr) return; const key=tr.dataset.key;
  if(t.matches("[data-rpsel]")){ if(t.checked) rpSel.add(key); else rpSel.delete(key); rpBulk(); }
});
const dataOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && +v.slice(0,4)>=2000 && +v.slice(0,4)<=2100;
// data prevista: grava só ao sair do campo (o "change" dispara a cada dígito do ano)
$("#rp-wrap").addEventListener("keydown",e=>{ if(e.key==="Enter" && e.target.matches("[data-rpprev]")) e.target.blur(); });
$("#rp-wrap").addEventListener("focusout",async e=>{ const t=e.target; if(!t.matches("[data-rpprev]")) return;
  const key=t.closest("tr").dataset.key; const x=linhasRepasse().find(l=>l.key===key); const v=t.value||"";
  if(v && !dataOk(v)){ toast("Data inválida: confira o ano."); t.value=x?x.prev:""; }
  else if(x && v!==(x.p.dataPrevista||x.prev||"")){ if(await gravarRepasses([{key,patch:{dataPrevista:v}}])) toast("Data prevista salva"); }
  if(rpPend){ rpPend=false; setTimeout(renderRepasses,0); } });
$("#rp-wrap").addEventListener("click",async e=>{
  const b=e.target.closest("[data-rppay],[data-rpundo]"); if(!b) return; const key=b.closest("tr").dataset.key; b.disabled=true;
  const patch=b.matches("[data-rppay]")?{pago:true,dataPagamento:todayISO()}:{pago:false,dataPagamento:""};
  if(await gravarRepasses([{key,patch}])){ rpSel.delete(key); toast(patch.pago?"Baixa registrada":"Baixa desfeita"); } else b.disabled=false;
});
$("#rp-baixar").addEventListener("click",async e=>{
  const b=e.currentTarget; const d=$("#rp-data").value||todayISO(); const keys=[...rpSel]; if(!keys.length) return;
  if(!dataOk(d)){ toast("Data inválida: confira o ano."); return; } b.disabled=true;
  if(await gravarRepasses(keys.map(key=>({key,patch:{pago:true,dataPagamento:d}})))){ rpSel.clear(); toast(keys.length+" baixa"+(keys.length>1?"s":"")+" registrada"+(keys.length>1?"s":"")); renderRepasses(); }
  b.disabled=false;
});
function rpTodos(on){ $$("#rp-wrap tr[data-key]").forEach(tr=>{ const c=tr.querySelector("[data-rpsel]"); if(!c) return; c.checked=on; if(on) rpSel.add(tr.dataset.key); else rpSel.delete(tr.dataset.key); }); rpBulk(); }
$("#rp-prev-aplicar").addEventListener("click",async e=>{
  const b=e.currentTarget; const d=$("#rp-prev-lote").value; const keys=[...rpSel]; if(!keys.length) return;
  if(!dataOk(d)){ toast("Informe uma data prevista válida."); return; }
  b.disabled=true;
  if(await gravarRepasses(keys.map(key=>({key,patch:{dataPrevista:d}})))){ rpSel.clear(); toast("Data prevista definida em "+nRep(keys.length)); renderRepasses(); }
  b.disabled=false;
});
$("#rp-limpar").addEventListener("click",()=>{ rpSel.clear(); renderRepasses(); });

/* ---------- Fechamentos ---------- */
const CFG_FECH_PADRAO={ taxa:0, socios:[] };
let fechamentos={}, despesas={}, cfgFech={...CFG_FECH_PADRAO}, feDraft=null, feDirty=false, margemMes={}, dpEdit=null;
const copia = x => JSON.parse(JSON.stringify(x));
const r2 = v => Math.round((+v||0)*100)/100;
const emiMes = r => String((r.nf&&r.nf.emissao)||r.emissao||"").slice(0,7);
const isContrato = r => isFixo(r) && !modeloDe(r).naoRecorrente;
const primeiro = n => String(n||"").trim().split(/\s+/)[0].toUpperCase();
function socioDe(nome, socios){ const f=primeiro(nome); if(!f) return ""; const s=(socios||cfgFech.socios).find(x=>primeiro(x.nome)===f); return s? s.nome : ""; }
function indexFech(){ margemMes={}; Object.values(fechamentos).forEach(f=>(f.notas||[]).forEach(n=>{ margemMes[n.relId]=f.mes||f.id; })); }
function distrib(excl){ // o que já entrou em outros fechamentos
  const notas={}, reps={}, desp={};
  Object.values(fechamentos).forEach(f=>{ if(f.id===excl) return; const m=f.mes||f.id;
    (f.notas||[]).forEach(n=>notas[n.relId]=m); (f.repSocios||[]).forEach(p=>reps[p.relId+"|"+p.i]=m); (f.despesas||[]).forEach(d=>desp[d.id]=m); });
  relatorios.forEach(r=>{ if(r.margemExterna) notas[r.id]=notas[r.id]||r.margemExterna; (r.repasses||[]).forEach((p,i)=>{ if(p.fechamentoExterno) reps[r.id+"|"+i]=reps[r.id+"|"+i]||p.fechamentoExterno; }); }); // já apurados fora do painel (Excel)
  return {notas,reps,desp};
}
function snapNota(r){ return { cliente:r.cliente.nome, servico:r.cliente.servico||"", competencia:r.competencia, nf:(r.nf&&r.nf.numero)||"", emissao:(r.nf&&r.nf.emissao)||r.emissao||"",
  valor:r2(+r.totalValor||calc(r).val), repasse:r2((r.repasses||[]).reduce((a,p)=>a+(+p.valor||0),0)) }; }
function notaLinha(n,f){ const r=f.status!=="fechado" && relatorios.find(x=>x.id===n.relId); const sn=r? snapNota(r) : (n.snap||{});
  const tx=(n.taxa!=null&&n.taxa!=="")? +n.taxa : (+f.taxa||0);
  const valor=+sn.valor||0, imp=r2(valor*tx/100), rep=+sn.repasse||0; return {...sn, valor, tx, txProprio:n.taxa!=null&&n.taxa!=="", imp, rep, liq:r2(valor-imp-rep), sumiu: f.status!=="fechado" && !r}; }
function repLinha(p,f){ if(f.status==="fechado") return p; const r=relatorios.find(x=>x.id===p.relId); const q=r&&(r.repasses||[])[p.i];
  return q? {...p, consultor:q.consultor, valor:+q.valor||0, cliente:r.cliente.nome, servico:r.cliente.servico||"", competencia:r.competencia} : {...p, sumiu:true}; }
function despLinha(d,f){ if(f.status==="fechado") return d; const x=despesas[d.id]; return x? {...d, descricao:x.descricao, valor:+x.valor||0, socio:x.socio, data:x.data} : {...d, sumiu:true}; }
function taxaAnterior(r,M){ // último percentual próprio usado para o mesmo cliente/serviço
  const fs=Object.values(fechamentos).filter(f=>(f.mes||f.id)<M).sort((a,b)=>(b.mes||b.id).localeCompare(a.mes||a.id));
  for(const f of fs){ const hit=(f.notas||[]).filter(n=>n.taxa!=null&&n.taxa!==""&&n.clienteId===r.clienteId);
    const mesmo=hit.find(n=>(n.snap&&n.snap.servico||"")===(r.cliente.servico||"")); if(mesmo) return +mesmo.taxa; if(hit.length) return +hit[0].taxa; }
  return null; }
function novoFechamento(M){
  const D=distrib(M), ant=prevComp(M);
  const elig=relatorios.filter(r=>r.status!=="rascunho" && (+r.totalValor||0)>0 && !D.notas[r.id]);
  const notas=elig.filter(r=> isContrato(r) ? emiMes(r)===M : emiMes(r)===ant).map(r=>{ const n={relId:r.id, tipo:isContrato(r)?"contrato":"avulso", antecipado:false}; const tx=taxaAnterior(r,M); if(tx!=null) n.taxa=tx; return n; });
  const repSocios=[]; relatorios.filter(r=>r.competencia===ant).forEach(r=>(r.repasses||[]).forEach((p,i)=>{ const so=socioDe(p.consultor); if(so && +p.valor && !D.reps[r.id+"|"+i]) repSocios.push({relId:r.id,i,socio:so}); }));
  const desp=Object.values(despesas).filter(d=>!D.desp[d.id] && d.fechamento===M).map(d=>({id:d.id}));
  return { id:M, mes:M, status:"rascunho", taxa:cfgFech.taxa, socios:copia(cfgFech.socios), notas, repSocios, despesas:desp, ajustes:{}, obs:"" };
}
const fechCompleto = f => ({...f, notas:f.notas||[], repSocios:f.repSocios||[], despesas:f.despesas||[], ajustes:f.ajustes||{}, socios:f.socios||copia(cfgFech.socios)});
function totaisFech(f){
  const N=f.notas.map(n=>({n, ...notaLinha(n,f)}));
  const C=N.filter(x=>x.n.tipo==="contrato"), A=N.filter(x=>x.n.tipo!=="contrato");
  const sum=(a,k)=>r2(a.reduce((s,x)=>s+(+x[k]||0),0));
  const D=f.despesas.map(d=>despLinha(d,f)), R=f.repSocios.map(p=>repLinha(p,f));
  const lc=sum(C,"liq"), la=sum(A,"liq"), dsp=sum(D,"valor"), lucroC=r2(lc-dsp), lucro=r2(lucroC+la);
  const socios=f.socios.map(s=>{ const pct=+s.pct||0; const mC=r2(lucroC*pct/100), mA=r2(la*pct/100);
    const reps=R.filter(p=>p.socio===s.nome), rmb=D.filter(d=>d.socio===s.nome); const aj=f.ajustes&&f.ajustes[s.nome]||{};
    const tRep=sum(reps,"valor"), tRmb=sum(rmb,"valor"), tAj=r2(+aj.valor||0);
    return {...s, pct, mC, mA, margem:r2(mC+mA), reps, rmb, tRep, tRmb, aj, tAj, total:r2(mC+mA+tRep+tRmb+tAj)}; });
  return {C,A,D,R,lc,la,dsp,lucroC,lucro,socios, fat:sum(N,"valor"), imp:sum(N,"imp"), rep:sum(N,"rep")};
}
function renderFech(){
  const L=$("#fe-list");
  const nm=$("#fe-novo-mes"); if(!nm.value) nm.value=todayISO().slice(0,7);
  const fs=Object.values(fechamentos).sort((a,b)=>(b.mes||b.id).localeCompare(a.mes||a.id));
  const nomes=cfgFech.socios.map(s=>s.nome);
  L.innerHTML = !loaded? '<div class="empty">Carregando…</div>' : !fs.length? '<div class="empty"><strong>Nenhum fechamento ainda</strong>Escolha o mês e clique em “Novo fechamento”. O painel já traz os contratos emitidos no mês, os serviços avulsos emitidos no mês anterior, os repasses dos sócios e as despesas a reembolsar.</div>'
    : `<table class="list"><thead><tr><th>Mês</th><th>Situação</th><th class="num">Faturamento</th><th class="num">Lucro</th>${nomes.map(n=>`<th class="num">${esc(primeiro(n))}</th>`).join("")}<th class="num">Ações</th></tr></thead><tbody>`+
      fs.map(f=>{ const t=totaisFech(fechCompleto(f));
        return `<tr><td><b>${esc(compLabel(f.mes||f.id))}</b></td><td><span class="chip ${f.status==="fechado"?"pago":"rascunho"}">${f.status==="fechado"?"Fechado":"Rascunho"}</span></td>
        <td class="num">${esc(brl.format(t.fat))}</td><td class="num"><b>${esc(brl.format(t.lucro))}</b></td>${nomes.map(n=>{ const so=t.socios.find(x=>x.nome===n); return `<td class="num">${esc(brl.format(so?so.total:0))}</td>`; }).join("")}
        <td><div class="row-actions"><button class="btn small" type="button" data-feopen="${esc(f.id)}">Abrir</button></div></td></tr>`; }).join("")+"</tbody></table>";
  renderFeEdit(); renderDesp();
}
function feOpts(){ // notas que ainda podem entrar (antecipar ou atrasadas)
  const D=distrib(feDraft.id); const ja=new Set(feDraft.notas.map(n=>n.relId));
  return relatorios.filter(r=>r.status!=="rascunho" && (+r.totalValor||0)>0 && !D.notas[r.id] && !ja.has(r.id)).sort((a,b)=>(b.competencia||"").localeCompare(a.competencia||""));
}
function feRepOpts(){ const D=distrib(feDraft.id); const ja=new Set(feDraft.repSocios.map(p=>p.relId+"|"+p.i)); const out=[];
  relatorios.forEach(r=>(r.repasses||[]).forEach((p,i)=>{ const so=socioDe(p.consultor,feDraft.socios); const k=r.id+"|"+i; if(so && +p.valor && !D.reps[k] && !ja.has(k)) out.push({r,p,i,so}); }));
  return out.sort((a,b)=>(b.r.competencia||"").localeCompare(a.r.competencia||"")); }
function feDespOpts(){ const D=distrib(feDraft.id); const ja=new Set(feDraft.despesas.map(d=>d.id)); return Object.values(despesas).filter(d=>!D.desp[d.id]&&!ja.has(d.id)).sort((a,b)=>String(a.data).localeCompare(String(b.data))); }
function renderFeEdit(){
  const E=$("#fe-edit"); if(!feDraft){ E.hidden=true; E.innerHTML=""; return; }
  const f=feDraft, t=totaisFech(f), lock=f.status==="fechado", M=f.mes;
  const money=v=>esc(brl.format(+v||0)), cls=v=>(+v<0?' class="num neg"':' class="num"'), tot=(a,k)=>a.reduce((s,x)=>s+x[k],0);
  const tblNotas=arr=>`<div style="overflow-x:auto"><table class="fe-tbl"><thead><tr><th>Cliente · serviço</th><th>Compet.</th><th>NF</th><th>Emissão</th><th class="num">Valor</th><th class="num">Impostos (%)</th><th class="num">Impostos (R$)</th><th class="num">Repasses</th><th class="num">Líquido</th><th></th></tr></thead><tbody>`+
    (arr.length? arr.map(x=>`<tr><td><b>${esc(x.cliente||"?")}</b>${x.n.antecipado?' <span class="chip emitido">Antecipada</span>':''}${x.sumiu?' <span class="chip vencido">Relatório excluído</span>':''}<div class="hint">${esc(x.servico||"")}</div></td>
      <td>${esc(compLabelShort(x.competencia))}</td><td>${esc(x.nf||"—")}</td><td>${esc(brDate(x.emissao))}</td><td class="num">${money(x.valor)}</td><td class="num">${lock? esc(pctTxt(x.tx)) : `<input data-fetx="${esc(x.n.relId)}" inputmode="decimal" aria-label="Percentual de impostos desta nota" value="${esc(num2.format(x.tx))}" style="width:72px;padding:3px 6px;text-align:right${x.txProprio?";font-weight:700;border-color:var(--accent)":""}">`}</td><td class="num">${money(x.imp)}</td><td class="num">${money(x.rep)}</td><td${cls(x.liq)}><b>${money(x.liq)}</b></td>
      <td>${lock?"":`<button class="icon-btn" type="button" data-fedel-nota="${esc(x.n.relId)}" aria-label="Tirar do fechamento">×</button>`}</td></tr>`).join("")
     : `<tr><td colspan="10" class="hint">Nenhuma nota.</td></tr>`)+
    `</tbody><tfoot><tr><td colspan="4">Total</td><td class="num">${money(tot(arr,"valor"))}</td><td></td><td class="num">${money(tot(arr,"imp"))}</td><td class="num">${money(tot(arr,"rep"))}</td><td${cls(tot(arr,"liq"))}>${money(tot(arr,"liq"))}</td><td></td></tr></tfoot></table></div>`;
  const opts=lock?[]:feOpts(), ropts=lock?[]:feRepOpts(), dopts=lock?[]:feDespOpts();
  const neg=v=>+v<0?' class="neg"':'';
  E.hidden=false;
  E.innerHTML=`<div class="card ${lock?"fe-locked":""}">
    <div class="fe-head"><div><h3>Fechamento ${esc(compLabel(M))}</h3><div class="hint">Contratos emitidos em ${esc(compLabelShort(M))} · serviços avulsos emitidos em ${esc(compLabelShort(prevComp(M)))} · repasses dos sócios da competência ${esc(compLabelShort(prevComp(M)))}</div></div>
      <div class="actions"><span class="chip ${lock?"pago":"rascunho"}">${lock?"Fechado":"Rascunho"}</span><span class="hint" id="fe-state">${feDirty?"Alterações não salvas":""}</span>
        ${lock?'<button class="btn small" type="button" id="fe-reabrir">Reabrir</button>':'<button class="btn small" type="button" id="fe-salvar">Salvar</button><button class="btn small primary" type="button" id="fe-fechar">Salvar e fechar</button>'}
        <button class="btn small" type="button" id="fe-pdf">Baixar PDF</button>${lock?"":'<button class="btn small ghost danger" type="button" id="fe-excluir">Excluir</button>'}<button class="btn small ghost" type="button" id="fe-fechar-ed">Fechar painel</button></div></div>
    <div class="fe-cfg"><div class="field"><label for="fe-taxa">Impostos e desp. fixas – padrão (%)</label><input id="fe-taxa" inputmode="decimal" value="${esc(num2.format(+f.taxa||0))}"></div>
      ${f.socios.map((s,i)=>`<div class="field"><label for="fe-pct-${i}">Margem ${esc(primeiro(s.nome))} (%)</label><input id="fe-pct-${i}" data-fepct="${i}" inputmode="decimal" value="${esc(num2.format(+s.pct||0))}"></div>`).join("")}</div>

    <div class="fe-sec"><h4>Contratos</h4><p class="hint">Margem apurada no próprio mês. Os repasses dos contratados já saem daqui. O percentual de impostos pode ser mudado em cada nota (em destaque quando difere do padrão); no próximo fechamento o mesmo cliente já vem com o último percentual usado.</p>${tblNotas(t.C)}</div>
    <div class="fe-sec"><h4>Serviços avulsos</h4><p class="hint">Faturamento do mês anterior. Notas antecipadas entram aqui e ficam marcadas, para não serem distribuídas de novo.</p>${tblNotas(t.A)}
      ${lock?"":`<div class="fe-add"><select id="fe-add-nota" aria-label="Incluir nota"><option value="">+ Incluir outra nota (antecipar ou atrasada)…</option>${opts.map(r=>`<option value="${esc(r.id)}">${esc(compLabelShort(r.competencia))} · ${esc(r.cliente.nome)} · ${esc(r.cliente.servico||"")} · ${esc(brl.format(+r.totalValor||0))}${r.nf&&r.nf.numero?" · NF "+esc(r.nf.numero):""}</option>`).join("")}</select>
        <select id="fe-add-tipo" aria-label="Entra como" style="max-width:200px"><option value="">Tipo automático</option><option value="avulso">Como avulso</option><option value="contrato">Como contrato</option></select><button class="btn small" type="button" id="fe-add-nota-btn">Incluir</button></div>`}</div>

    <div class="fe-sec"><h4>Despesas reembolsáveis</h4><p class="hint">Saem do lucro dos contratos e voltam para o sócio que pagou.</p>
      <div style="overflow-x:auto"><table class="fe-tbl"><thead><tr><th>Data</th><th>Descrição</th><th>Quem pagou</th><th class="num">Valor</th><th></th></tr></thead><tbody>${t.D.length? t.D.map(d=>`<tr><td>${esc(brDate(d.data))}</td><td>${esc(d.descricao||"")}${d.sumiu?' <span class="chip vencido">Excluída</span>':''}</td><td>${esc(d.socio||"—")}</td><td class="num">${money(d.valor)}</td><td>${lock?"":`<button class="icon-btn" type="button" data-fedel-desp="${esc(d.id)}" aria-label="Tirar">×</button>`}</td></tr>`).join("") : '<tr><td colspan="5" class="hint">Nenhuma despesa neste fechamento.</td></tr>'}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="num">${money(t.dsp)}</td><td></td></tr></tfoot></table></div>
      ${lock?"":`<div class="fe-add" id="fe-dp-form"><input type="date" id="fe-dp-data" value="${esc(todayISO())}" aria-label="Data" style="max-width:150px"><input id="fe-dp-desc" placeholder="Descrição (ex.: Claude AI – Diego)" aria-label="Descrição" style="flex:2;min-width:180px"><select id="fe-dp-socio" aria-label="Quem pagou" style="max-width:180px">${f.socios.map(x=>`<option>${esc(x.nome)}</option>`).join("")}<option value="EMPRESA">Empresa (sem reembolso)</option></select><input id="fe-dp-valor" inputmode="decimal" placeholder="Valor" aria-label="Valor" style="max-width:110px"><button class="btn small primary" type="button" id="fe-dp-lancar">Lançar despesa</button></div>`}
      ${lock||!dopts.length?"":`<div class="fe-add"><select id="fe-add-desp" aria-label="Incluir despesa"><option value="">+ Incluir despesa…</option>${dopts.map(d=>`<option value="${esc(d.id)}">${esc(brDate(d.data))} · ${esc(d.descricao)} · ${esc(d.socio||"")} · ${esc(brl.format(+d.valor||0))}</option>`).join("")}</select><button class="btn small" type="button" id="fe-add-desp-btn">Incluir</button></div>`}</div>

    <div class="fe-sec"><h4>Resultado</h4>
      <div class="fe-res">
        ${[["Faturamento",t.fat],["Impostos e desp. fixas",t.imp],["Repasses",t.rep],["Despesas reembolsáveis",t.dsp],["Lucro contratos",t.lucroC],["Margem avulsos",t.la],["Lucro a distribuir",t.lucro]].map(([l,v])=>`<div class="kpi"><span class="lbl">${esc(l)}</span><div class="n"${+v<0?' style="color:var(--danger)"':''}>${money(v)}</div></div>`).join("")}
      </div></div>

    <div class="fe-sec"><h4>Por sócio</h4>
      <div class="fe-socios">${t.socios.map((s,si)=>`<div class="fe-socio"><h5>${esc(s.nome)} · ${esc(pctTxt(s.pct))}</h5>
        <div class="ln"><span>Margem dos contratos</span><span${neg(s.mC)}>${money(s.mC)}</span></div>
        <div class="ln"><span>Margem dos avulsos</span><span${neg(s.mA)}>${money(s.mA)}</span></div>
        <div class="ln"><span>Repasses próprios (${s.reps.length})</span><span>${money(s.tRep)}</span></div>
        ${s.reps.length?`<ul class="fe-itens">${s.reps.map(p=>`<li><span>${esc(compLabelShort(p.competencia))} · ${esc(p.cliente||"?")} · ${esc(p.servico||"")}${p.sumiu?" (excluído)":""}</span><span>${money(p.valor)} ${lock?"":`<button class="icon-btn" type="button" data-fedel-rep="${esc(p.relId+"|"+p.i)}" aria-label="Tirar">×</button>`}</span></li>`).join("")}</ul>`:""}
        <div class="ln"><span>Reembolsos</span><span>${money(s.tRmb)}</span></div>
        <div class="ln" style="align-items:center"><span>Ajuste <input data-feaj-desc="${si}" aria-label="Motivo do ajuste" placeholder="motivo (ex.: margem anterior)" value="${esc(s.aj.desc||"")}" style="width:170px;padding:3px 6px;font-size:12px"></span><input data-feaj="${si}" aria-label="Valor do ajuste" inputmode="decimal" value="${esc(s.tAj?num2.format(s.tAj):"")}" placeholder="0,00" style="width:100px;padding:3px 6px;text-align:right"></div>
        <div class="ln tot"><span>Total a receber</span><span${neg(s.total)}>${money(s.total)}</span></div></div>`).join("")}</div>
      ${lock||!ropts.length?"":`<div class="fe-add"><select id="fe-add-rep" aria-label="Incluir repasse de sócio"><option value="">+ Incluir outro repasse de sócio…</option>${ropts.map(x=>`<option value="${esc(x.r.id+"|"+x.i)}">${esc(primeiro(x.so))} · ${esc(compLabelShort(x.r.competencia))} · ${esc(x.r.cliente.nome)} · ${esc(x.r.cliente.servico||"")} · ${esc(brl.format(+x.p.valor||0))}</option>`).join("")}</select><button class="btn small" type="button" id="fe-add-rep-btn">Incluir</button></div>`}
    </div>
    <div class="fe-sec"><h4>Repasses a pagar em ${esc(compLabelShort(M))}</h4><p class="hint">Todos os repasses com data prevista neste mês (ou pagos neste mês, quando não há previsão). A baixa é dada na aba Repasses.</p><div style="overflow-x:auto">${repMesHTML(M,false)}</div></div>
    <div class="fe-sec"><div class="field"><label for="fe-obs">Observações</label><textarea id="fe-obs" style="min-height:60px"${lock?" readonly":""}>${esc(f.obs||"")}</textarea></div></div>
  </div>`;
}
function repassesDoMes(M){ // repasses com previsão (ou pagamento, se não houver previsão) no mês do fechamento
  const out=[];
  relatorios.forEach(r=>(r.repasses||[]).forEach((p,i)=>{ if(!(+p.valor)) return;
    const prev=prevRepasse(r,p); const ref=prev||(p.pago?(p.dataPagamento||""):""); if(String(ref).slice(0,7)!==M) return;
    out.push({r,p,i,prev,sit:repSit(p,prev),cons:(p.consultor||"").trim()||"(sem consultor)"}); }));
  return out.sort((a,b)=>a.cons.localeCompare(b.cons)||String(a.prev||a.p.dataPagamento).localeCompare(String(b.prev||b.p.dataPagamento)));
}
function repMesHTML(M, pdf){
  const L=repassesDoMes(M); const money=v=>esc(brl.format(+v||0));
  const ab=L.filter(x=>x.sit!=="pago"), pg=L.filter(x=>x.sit==="pago"); const soma=a=>a.reduce((s,x)=>s+(+x.p.valor||0),0);
  const sit=x=> pdf ? (x.sit==="pago"?"Pago "+esc(brDate(x.p.dataPagamento)):x.sit==="vencido"?"Vencido":"A pagar") : repSitHTML(x.p,x.prev);
  let rows=""; let grupo=null;
  L.forEach(x=>{ if(x.cons!==grupo){ grupo=x.cons; const g=L.filter(y=>y.cons===x.cons); rows+=`<tr class="grp"><td colspan="6">${esc(x.cons)}<span>${nRep(g.length)} · ${money(soma(g))}</span></td></tr>`; }
    rows+=`<tr><td>${esc(x.r.cliente.nome)}<div class="hint">${esc(x.r.cliente.servico||"")}</div></td><td>${esc(compLabelShort(x.r.competencia))}</td><td>${esc(x.r.nf&&x.r.nf.numero||"—")}</td><td>${esc(brDate(x.prev))}</td><td class="${pdf?"n":"num"}">${money(x.p.valor)}</td><td>${sit(x)}</td></tr>`; });
  const head=`<thead><tr><th>Cliente · serviço</th><th>Compet.</th><th>NF</th><th>Previsto</th><th class="${pdf?"n":"num"}">Valor</th><th>Situação</th></tr></thead>`;
  const foot=`<tfoot><tr><td colspan="4">A pagar ${money(soma(ab))} · Pago ${money(soma(pg))}</td><td class="${pdf?"n":"num"}">${money(soma(L))}</td><td></td></tr></tfoot>`;
  return L.length? `<table class="${pdf?"":"fe-tbl"}">${head}<tbody>${rows}</tbody>${foot}</table>` : `<p class="hint">Nenhum repasse com previsão ou pagamento em ${esc(compLabelShort(M))}.</p>`;
}
function fechPdfHTML(f){
  const t=totaisFech(f), M=f.mes, lock=f.status==="fechado", money=v=>esc(brl.format(+v||0)), cls=v=>+v<0?"n neg":"n", tot=(a,k)=>a.reduce((s,x)=>s+x[k],0);
  const notas=(arr,titulo)=>`<h2>${titulo}</h2>${arr.length?`<table><thead><tr><th>Cliente · serviço</th><th>Compet.</th><th>NF</th><th>Emissão</th><th class="n">Valor</th><th class="n">Imp. %</th><th class="n">Impostos</th><th class="n">Repasses</th><th class="n">Líquido</th></tr></thead><tbody>${arr.map(x=>`<tr><td>${esc(x.cliente||"?")}${x.n.antecipado?" <b>(antecipada)</b>":""}<div class="hint">${esc(x.servico||"")}</div></td><td>${esc(compLabelShort(x.competencia))}</td><td>${esc(x.nf||"—")}</td><td>${esc(brDate(x.emissao))}</td><td class="n">${money(x.valor)}</td><td class="n">${esc(pctTxt(x.tx))}</td><td class="n">${money(x.imp)}</td><td class="n">${money(x.rep)}</td><td class="${cls(x.liq)}"><b>${money(x.liq)}</b></td></tr>`).join("")}</tbody>
    <tfoot><tr><td colspan="4">Total</td><td class="n">${money(tot(arr,"valor"))}</td><td></td><td class="n">${money(tot(arr,"imp"))}</td><td class="n">${money(tot(arr,"rep"))}</td><td class="${cls(tot(arr,"liq"))}">${money(tot(arr,"liq"))}</td></tr></tfoot></table>`:'<p class="hint">Nenhuma nota.</p>'}`;
  const S=t.socios;
  const linha=(rot,fn,b)=>`<tr${b?' class="tot"':""}><td>${rot}</td>${S.map(s=>`<td class="${cls(fn(s))}">${money(fn(s))}</td>`).join("")}</tr>`;
  const agora=new Date();
  return `<div class="hd"><img src="${LOGO_DARK}" alt="Visitor"><div style="text-align:right"><h1>Fechamento ${esc(compLabel(M))}</h1><div style="margin-top:6px"><span class="st ${lock?"fechado":"rascunho"}">${lock?"FECHADO":"RASCUNHO"}</span></div><div class="sub">Gerado em ${esc(brDate(todayISO()))} às ${pad(agora.getHours())}:${pad(agora.getMinutes())}</div></div></div>
    ${lock?"":'<p class="hint" style="margin:0 0 8px;color:#7a5200"><b>Documento em rascunho:</b> valores sujeitos a alteração até o fechamento.</p>'}
    <h2>Resultado</h2>
    <div class="kp"><div><span>Faturamento</span><b>${money(t.fat)}</b></div><div><span>Impostos e desp. fixas</span><b>${money(t.imp)}</b></div><div><span>Repasses</span><b>${money(t.rep)}</b></div><div><span>Despesas reembolsáveis</span><b>${money(t.dsp)}</b></div>
      <div><span>Lucro contratos</span><b class="${+t.lucroC<0?"neg":""}">${money(t.lucroC)}</b></div><div><span>Margem avulsos</span><b class="${+t.la<0?"neg":""}">${money(t.la)}</b></div><div class="dest" style="grid-column:span 2"><span>Lucro a distribuir</span><b>${money(t.lucro)}</b></div></div>
    <h2>Por sócio</h2>
    <table><thead><tr><th></th>${S.map(s=>`<th class="n">${esc(s.nome)} · ${esc(pctTxt(s.pct))}</th>`).join("")}</tr></thead><tbody>
      ${linha("Margem dos contratos",s=>s.mC)}${linha("Margem dos avulsos",s=>s.mA)}${linha("Repasses próprios",s=>s.tRep)}${linha("Reembolsos",s=>s.tRmb)}${S.some(s=>s.tAj)?linha("Ajuste",s=>s.tAj):""}${linha("Total a receber",s=>s.total,true)}</tbody></table>
    ${S.map(s=>s.reps.length?`<p class="hint" style="margin:6px 0 0"><b>Repasses próprios – ${esc(primeiro(s.nome))}:</b> ${s.reps.map(p=>esc(compLabelShort(p.competencia))+" · "+esc(p.cliente||"?")+" "+money(p.valor)).join("; ")}</p>`:"").join("")}
    ${notas(t.C,"Contratos")}
    ${notas(t.A,"Serviços avulsos")}
    <h2>Despesas reembolsáveis</h2>${t.D.length?`<table><thead><tr><th>Data</th><th>Descrição</th><th>Quem pagou</th><th class="n">Valor</th></tr></thead><tbody>${t.D.map(d=>`<tr><td>${esc(brDate(d.data))}</td><td>${esc(d.descricao||"")}</td><td>${esc(d.socio||"—")}</td><td class="n">${money(d.valor)}</td></tr>`).join("")}</tbody><tfoot><tr><td colspan="3">Total</td><td class="n">${money(t.dsp)}</td></tr></tfoot></table>`:'<p class="hint">Nenhuma despesa.</p>'}
    <h2>Repasses a pagar em ${esc(compLabelShort(M))}</h2>${repMesHTML(M,true)}
    ${f.obs?`<h2>Observações</h2><p>${esc(f.obs).replace(/\n/g,"<br>")}</p>`:""}
    <div class="ft"><span>VISITOR CONSULTORIA LTDA. · CNPJ 40.713.691/0001-95</span><span>Fechamento ${esc(compLabel(M))} · ${lock?"FECHADO":"RASCUNHO"}</span></div>`;
}
const fechPDF = f => baixarPDF("FECHAMENTO_"+String(f.mes).replace("-","")+"_"+(f.status==="fechado"?"FECHADO":"RASCUNHO"),"fe-pdf",fechPdfHTML(f));
function feFechado(){ // o mês pode ter sido fechado em outra janela
  const g=fechamentos[feDraft.id]; if(!g||g.status!=="fechado") return false;
  toast(lockMsg(g.mes||g.id)); feDraft=fechCompleto(copia(g)); feDirty=false; renderFeEdit(); return true; }
function feMark(){ feDirty=true; const st=$("#fe-state"); if(st) st.textContent="Alterações não salvas"; }
async function feSalvar(status,reabrir){
  if(!db){ toast("Indisponível no momento."); return false; }
  if(!reabrir && feFechado()) return false;
  const f=feDraft; const st=status||f.status||"rascunho"; const vivo={status:"rascunho"};
  const body={ mes:f.mes, status:st, taxa:+f.taxa||0, socios:f.socios, obs:f.obs||"", ajustes:f.ajustes||{},
    notas:f.notas.map(n=>{ const r=relatorios.find(x=>x.id===n.relId); return {relId:n.relId, clienteId:r? r.clienteId : (n.clienteId||""), tipo:n.tipo, antecipado:!!n.antecipado, ...((n.taxa!=null&&n.taxa!=="")?{taxa:+n.taxa}:{}), snap: r? snapNota(r) : (n.snap||null)}; }),
    repSocios:f.repSocios.map(p=>{ const x=repLinha(p,vivo); return {relId:p.relId, i:p.i, socio:p.socio, consultor:x.consultor||p.consultor||"", valor:+x.valor||0, cliente:x.cliente||p.cliente||"", servico:x.servico||p.servico||"", competencia:x.competencia||p.competencia||""}; }),
    despesas:f.despesas.map(d=>{ const x=despLinha(d,vivo); return {id:d.id, descricao:x.descricao||"", valor:+x.valor||0, socio:x.socio||"", data:x.data||""}; }),
    atualizadoEm:new Date().toISOString() };
  const t=totaisFech({...body, status:"fechado"}); body.totais={ faturamento:t.fat, impostos:t.imp, repasses:t.rep, despesas:t.dsp, lucro:t.lucro, socios:Object.fromEntries(t.socios.map(s=>[s.nome,s.total])) };
  if(!fechamentos[f.id]) body.criadoEm=body.atualizadoEm;
  // despesas tiradas deste fechamento deixam de apontar para ele (senão voltariam ao reabrir)
  try{ for(const d of Object.values(despesas)) if(d.fechamento===f.mes && !body.despesas.some(x=>x.id===d.id)) await db.doc("despesas/"+d.id).update({fechamento:""}); }catch{ /* não impede salvar o fechamento */ }
  try{ const out=fechamentos[f.id]?{...fechamentos[f.id],...body}:body; delete out.id; await db.doc("fechamentos/"+f.id).set(out,{reabrir:!!reabrir}); feDraft={...copia(body),id:f.id}; feDirty=false; toast(st==="fechado"?"Fechamento fechado":"Fechamento salvo"); renderFech(); return true; }
  catch(err){ toast(erroMsg(err,"Não foi possível salvar. Tente de novo.")); return false; }
}
function rolarFech(){ $("#fe-edit").scrollIntoView({behavior:"smooth"}); }
$("#fe-novo").addEventListener("click",()=>{ const M=$("#fe-novo-mes").value; if(!M){ toast("Escolha o mês."); return; }
  if(!loaded||!fechOk){ toast("Os dados ainda não carregaram. Tente de novo em instantes."); return; }
  if(fechamentos[M]){ abrirFech(M); toast("Esse mês já tem fechamento: aberto para edição."); return; }
  feDraft=novoFechamento(M); feDirty=true; renderFeEdit(); rolarFech(); });
function abrirFech(id){ feDraft=fechCompleto(copia(fechamentos[id])); feDraft.mes=feDraft.mes||id; feDirty=false;
  if(feDraft.status!=="fechado"){ const D=distrib(feDraft.id); Object.values(despesas).filter(d=>d.fechamento===feDraft.mes && !D.desp[d.id] && !feDraft.despesas.some(x=>x.id===d.id)).forEach(d=>{ feDraft.despesas.push({id:d.id}); feDirty=true; }); }
  renderFeEdit(); rolarFech(); }
$("#fe-list").addEventListener("click",e=>{ const b=e.target.closest("[data-feopen]"); if(b) abrirFech(b.dataset.feopen); });
$("#fe-edit").addEventListener("input",e=>{ const t=e.target; if(!feDraft||feDraft.status==="fechado") return;
  if(t.id==="fe-taxa"){ feDraft.taxa=parseMoney(t.value); feMark(); return; }
  if(t.dataset.fetx!=null){ const n=feDraft.notas.find(x=>x.relId===t.dataset.fetx); if(n){ const v=t.value.trim(); if(v==="") delete n.taxa; else n.taxa=parseMoney(v); feMark(); } return; }
  if(t.dataset.fepct!=null){ feDraft.socios[+t.dataset.fepct].pct=parseMoney(t.value); feMark(); return; }
  if(t.dataset.feaj!=null||t.dataset.feajDesc!=null){ const s=feDraft.socios[+(t.dataset.feaj??t.dataset.feajDesc)]; feDraft.ajustes=feDraft.ajustes||{}; const a=feDraft.ajustes[s.nome]=feDraft.ajustes[s.nome]||{};
    if(t.dataset.feaj!=null) a.valor=parseMoney(t.value); else a.desc=t.value; feMark(); return; }
  if(t.id==="fe-obs"){ feDraft.obs=t.value; feMark(); } });
$("#fe-edit").addEventListener("change",e=>{ const t=e.target; if(!(t.id==="fe-taxa"||t.dataset.fepct!=null||t.dataset.feaj!=null||t.dataset.fetx!=null)) return;
  setTimeout(()=>{ // recalcula o painel sem perder o campo em que a pessoa está
    const a=root.activeElement; const foc=a&&$("#fe-edit").contains(a)? (a.id? "#"+CSS.escape(a.id) : (d=>d?`[data-${d[0].replace(/[A-Z]/g,m=>"-"+m.toLowerCase())}="${CSS.escape(d[1])}"]`:"")(Object.entries(a.dataset)[0])) : "";
    renderFeEdit(); if(foc){ const el=$("#fe-edit").querySelector(foc); if(el) el.focus(); } },0); });
$("#fe-edit").addEventListener("click",async e=>{ const t=e.target; if(!feDraft) return;
  const dn=t.closest("[data-fedel-nota]"), dd=t.closest("[data-fedel-desp]"), dr=t.closest("[data-fedel-rep]");
  if(dn){ feDraft.notas=feDraft.notas.filter(n=>n.relId!==dn.dataset.fedelNota); feMark(); renderFeEdit(); return; }
  if(dd){ feDraft.despesas=feDraft.despesas.filter(d=>d.id!==dd.dataset.fedelDesp); feMark(); renderFeEdit(); return; }
  if(dr){ feDraft.repSocios=feDraft.repSocios.filter(p=>p.relId+"|"+p.i!==dr.dataset.fedelRep); feMark(); renderFeEdit(); return; }
  if(t.id==="fe-add-nota-btn"){ const id=$("#fe-add-nota").value; const r=relatorios.find(x=>x.id===id); if(!r) return;
    const tipo=$("#fe-add-tipo").value||(isContrato(r)?"contrato":"avulso"); const nn={relId:id, tipo, antecipado: tipo!=="contrato" && emiMes(r)>=feDraft.mes}; const tx=taxaAnterior(r,feDraft.mes); if(tx!=null) nn.taxa=tx; feDraft.notas.push(nn); feMark(); renderFeEdit(); return; }
  if(t.id==="fe-dp-lancar"){ if(!db){ toast("Indisponível no momento."); return; }
    const agora=new Date().toISOString(); const body={ data:$("#fe-dp-data").value||todayISO(), descricao:$("#fe-dp-desc").value.trim(), socio:$("#fe-dp-socio").value, valor:parseMoney($("#fe-dp-valor").value), fechamento:feDraft.mes, criadoEm:agora, atualizadoEm:agora };
    if(!body.descricao||!body.valor){ toast("Preencha descrição e valor."); return; }
    if(feFechado()) return;
    const id=uid(); t.disabled=true; try{ await db.doc("despesas/"+id).set(body); despesas[id]={...body,id}; if(!feDraft.despesas.some(d=>d.id===id)) feDraft.despesas.push({id}); if(await feSalvar()) toast("Despesa lançada no fechamento"); }catch(err){ toast(erroMsg(err,"Não foi possível lançar.")); t.disabled=false; } return; }
  if(t.id==="fe-add-desp-btn"){ const id=$("#fe-add-desp").value; if(!id) return; feDraft.despesas.push({id}); feMark(); renderFeEdit(); return; }
  if(t.id==="fe-add-rep-btn"){ const k=$("#fe-add-rep").value; if(!k) return; const [relId,i]=k.split("|"); const r=relatorios.find(x=>x.id===relId); const p=r&&(r.repasses||[])[+i]; if(!p) return;
    feDraft.repSocios.push({relId, i:+i, socio:socioDe(p.consultor,feDraft.socios)}); feMark(); renderFeEdit(); return; }
  if(t.id==="fe-pdf"){ t.disabled=true; await fechPDF(feDraft); t.disabled=false; return; }
  if(t.id==="fe-salvar"||t.id==="fe-fechar"||t.id==="fe-reabrir"){ t.disabled=true;
    const ok = t.id==="fe-salvar"? await feSalvar() : t.id==="fe-fechar"? await feSalvar("fechado") : await feSalvar("rascunho",true); if(!ok) t.disabled=false; return; }
  if(t.id==="fe-fechar-ed"){ if(feDirty && t.dataset.confirm!=="1"){ t.dataset.confirm="1"; t.textContent="Descartar alterações?"; return; } feDraft=null; feDirty=false; renderFeEdit(); return; }
  if(t.id==="fe-excluir"){ if(feFechado()) return; if(!confirmar2(t,"Confirmar exclusão","Excluir")) return;
    if(fechamentos[feDraft.id]&&db){ try{ await db.doc("fechamentos/"+feDraft.id).delete(); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); return; } }
    feDraft=null; feDirty=false; toast("Fechamento excluído"); renderFech(); }
});
/* Despesas reembolsáveis */
async function anexarDespesa(id, M, body){ // despesa lançada pelo cadastro entra no fechamento em rascunho daquele mês
  if(!M) return; if(feDraft && feDraft.mes===M && feDraft.status!=="fechado"){ if(!feDraft.despesas.some(d=>d.id===id)){ feDraft.despesas.push({id}); feMark(); renderFeEdit(); } return; }
  const f=fechamentos[M]; if(!f || f.status==="fechado" || (f.despesas||[]).some(d=>d.id===id)) return;
  try{ await db.doc("fechamentos/"+M).update({ despesas:[...(f.despesas||[]), {id, descricao:body.descricao||"", valor:+body.valor||0, socio:body.socio||"", data:body.data||""}] }); }catch{ /* entra ao abrir o fechamento */ }
}
function renderDesp(){
  const sel=$("#dp-socio"); const v=sel.value; sel.innerHTML=cfgFech.socios.map(s=>`<option>${esc(s.nome)}</option>`).join("")+'<option value="EMPRESA">Empresa (sem reembolso)</option>'; if(v) sel.value=v;
  if(!$("#dp-data").value) $("#dp-data").value=todayISO(); if(!$("#dp-fech").value) $("#dp-fech").value=todayISO().slice(0,7);
  const D=distrib(null); const fil=$("#dp-filtro").value;
  const list=Object.values(despesas).filter(d=>!fil||!D.desp[d.id]).sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  const tot=list.reduce((a,d)=>a+(+d.valor||0),0);
  $("#dp-list").innerHTML=list.length? `<table class="list"><thead><tr><th>Data</th><th>Descrição</th><th>Quem pagou</th><th class="num">Valor</th><th>Situação</th><th class="num">Ações</th></tr></thead><tbody>`+
    list.map(d=>`<tr><td>${esc(brDate(d.data))}</td><td>${esc(d.descricao)}</td><td>${esc(d.socio||"—")}</td><td class="num"><b>${esc(brl.format(+d.valor||0))}</b></td>
      <td>${D.desp[d.id]?`<span class="chip pago">Fechamento ${esc(compLabelShort(D.desp[d.id]))}</span>`:`<span class="chip emitido">A reembolsar${d.fechamento?" · "+esc(compLabelShort(d.fechamento)):""}</span>`}</td>
      <td><div class="row-actions">${D.desp[d.id]?"":`<button class="btn small ghost" type="button" data-dpedit="${esc(d.id)}">Editar</button><button class="btn small ghost" type="button" data-dpdup="${esc(d.id)}" title="Cria a mesma despesa no mês seguinte">Repetir no mês seguinte</button><button class="btn small ghost danger" type="button" data-dpdel="${esc(d.id)}">Excluir</button>`}</div></td></tr>`).join("")+
    `</tbody><tfoot><tr><td colspan="3"><b>Total</b></td><td class="num"><b>${esc(brl.format(tot))}</b></td><td colspan="2"></td></tr></tfoot></table>`
    : '<div class="empty">'+(fil?"Nenhuma despesa a reembolsar.":"Nenhuma despesa lançada.")+'</div>';
}
function dpLimpar(){ dpEdit=null; $("#dp-desc").value=""; $("#dp-valor").value=""; $("#dp-salvar").textContent="Adicionar"; $("#dp-cancelar").hidden=true; }
$("#dp-filtro").addEventListener("change",renderDesp);
$("#dp-form").addEventListener("submit",async e=>{ e.preventDefault(); if(!db){ toast("Indisponível no momento."); return; }
  const body={ data:$("#dp-data").value, descricao:$("#dp-desc").value.trim(), socio:$("#dp-socio").value, valor:parseMoney($("#dp-valor").value), fechamento:$("#dp-fech").value, atualizadoEm:new Date().toISOString() };
  if(!body.descricao||!body.valor){ toast("Preencha descrição e valor."); return; }
  if(dpEdit){ if(!podeGravar()) return; const m=despFechada(dpEdit); if(m){ toast(lockMsg(m)); return; } }
  const novo=!dpEdit, id=dpEdit||uid(); body.criadoEm=(!novo&&(despesas[id]||{}).criadoEm)||body.atualizadoEm;
  try{ await db.doc("despesas/"+id).set(body); if(novo) await anexarDespesa(id, body.fechamento, body); toast(novo?"Despesa lançada":"Despesa atualizada"); dpLimpar(); }
  catch(err){ toast(erroMsg(err,"Não foi possível salvar.")); } });
$("#dp-cancelar").addEventListener("click",dpLimpar);
$("#dp-list").addEventListener("click",async e=>{ const ed=e.target.closest("[data-dpedit]"), du=e.target.closest("[data-dpdup]"), de=e.target.closest("[data-dpdel]");
  if(ed){ const d=despesas[ed.dataset.dpedit]; dpEdit=d.id; $("#dp-data").value=d.data||""; $("#dp-desc").value=d.descricao||""; $("#dp-socio").value=d.socio||""; $("#dp-valor").value=num2.format(+d.valor||0); $("#dp-fech").value=d.fechamento||""; $("#dp-salvar").textContent="Salvar despesa"; $("#dp-cancelar").hidden=false; $("#dp-desc").focus(); }
  if(du&&db){ const d=despesas[du.dataset.dpdup]; const [y,m,dd]=String(d.data||todayISO()).split("-"); const n=nextComp(y+"-"+m); const [ny,nmm]=n.split("-").map(Number);
    const data=n+"-"+pad(Math.min(+dd||1,daysIn(ny,nmm))); const agora=new Date().toISOString(); const nd={...d, data, criadoEm:agora, atualizadoEm:agora}; delete nd.id;
    if(nd.fechamento) nd.fechamento=nextComp(nd.fechamento); // a cópia pertence ao fechamento do mês seguinte
    try{ const id=uid(); await db.doc("despesas/"+id).set(nd); await anexarDespesa(id, nd.fechamento, nd); toast("Despesa criada em "+brDate(data)); }catch(err){ toast(erroMsg(err,"Não foi possível criar.")); } }
  if(de){ if(!confirmar2(de,"Confirmar","Excluir")) return;
    if(!podeGravar()) return; { const m=despFechada(de.dataset.dpdel); if(m){ toast(lockMsg(m)); return; } }
    try{ await db.doc("despesas/"+de.dataset.dpdel).delete(); toast("Despesa excluída"); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); } }
});

/* ---------- Modelos de relatório ---------- */
let editModId=null;
const hm = min => fmtHM(+min||0);
function renderModelos(){
  $("#mod-list").innerHTML=Object.entries(MODELOS).map(([k,m])=>{ const uso=Object.values(clientes).filter(c=>(c.modelo||MODELO_PADRAO)===k).map(c=>c.nome);
    return `<button type="button" class="client-item" data-mid="${esc(k)}" aria-current="${k===editModId}"><span><b>${esc(m.nome)}</b><small>${esc(m.tipo==="semanal"?(m.semPor==="mes"?"Por O.S. (datas De/Até)":"Mensal · 1 O.S. por semana")+(m.semBacklog===false?"":" + backlog")+(m.textoLongo?" + texto longo":""):m.tipo==="sustentacao"?"Sustentação · "+(m.itensContrato||[]).map(i=>i.sigla||i.nome).join(" / "):m.rateio?"Rateio · "+(m.secoes||[]).map(s=>s.nome).join(" / "):"Quadro único")}</small><small>${esc(uso.length?uso.join(", "):"Nenhum cliente usa")}</small></span>${k===MODELO_PADRAO?'<span class="tag">Padrão</span>':""}</button>`; }).join("");
}
function secRow(sc){
  const opts=['<option value="">Cliente do relatório</option>'].concat(Object.values(clientes).sort((a,b)=>a.nome.localeCompare(b.nome)).map(c=>`<option value="${esc(c.id)}" ${sc&&sc.tomadorId===c.id?"selected":""}>${esc(c.nome)}</option>`)).join("");
  const d=document.createElement("div"); d.className="sec-row"; if(sc&&sc.id) d.dataset.id=sc.id;
  d.innerHTML=`<input class="s-nome" aria-label="Nome da seção" placeholder="Nome no relatório" value="${esc(sc?sc.nome:"")}"><input class="s-pref" aria-label="Prefixo do assunto" placeholder="[PREFIXO]" value="${esc(sc?(sc.prefixo||""):"")}"><select class="s-tom" aria-label="Empresa tomadora da nota">${opts}</select><button type="button" class="btn small ghost danger s-del" aria-label="Remover seção">×</button>`;
  return d;
}
const WD=[[1,"Seg"],[2,"Ter"],[3,"Qua"],[4,"Qui"],[5,"Sex"],[6,"Sáb"]];
function icRow(ic){ const d=document.createElement("div"); d.className="ic-row"; if(ic&&ic.id) d.dataset.id=ic.id;
  d.innerHTML=`<input class="i-nome" aria-label="Nome do item" placeholder="SUPORTE ESPECIALIZADO RH" value="${esc(ic?ic.nome:"")}"><input class="i-rot" aria-label="Rótulo no relatório" placeholder="SUSTENTAÇÃO CONTINUADA - RH" value="${esc(ic?(ic.rotulo||""):"")}"><input class="i-sig" aria-label="Sigla no calendário" placeholder="RH" value="${esc(ic?(ic.sigla||""):"")}"><input class="i-cons" aria-label="Consultor do item" placeholder="Consultor (opcional)" value="${esc(ic?(ic.consultor||""):"")}"><button type="button" class="btn small ghost danger i-del" aria-label="Remover item">×</button>
  <div class="wd">${WD.map(([n,l])=>`<label><input type="checkbox" class="i-d" value="${n}" ${ic&&(ic.dias||[]).includes(n)?"checked":""}> ${l}</label>`).join("")}</div>`; return d; }
function modoModelo(){ const t=$("#m-tipo").value, s=t==="sustentacao", w=t==="semanal"; const vis=(c,on)=>$$("#mod-form ."+c).forEach(el=>el.hidden=!on); vis("only-sust",s); vis("only-sem",w); vis("only-horas",!(s||w)); vis("only-fixo",s||w); $("#m-secoes-box").hidden=(s||w)||!$("#m-rateio").checked; }
function editModelo(id){
  editModId=id; const m=id?MODELOS[id]:null;
  $("#mod-title").textContent=m?m.nome:"Novo modelo";
  $("#m-nome").value=m?m.nome:""; $("#m-titulo").value=m?(m.titulo||""):"DETALHAMENTO DE SERVIÇOS PRESTADOS";
  $("#m-minrem").value=hm(m?(m.minimo||{}).REMOTO:120); $("#m-minpre").value=hm(m?(m.minimo||{}).PRESENCIAL:480);
  $("#m-venc").value=m&&m.vencDia?m.vencDia:"10"; $("#m-rateio").checked=!!(m&&m.rateio); $("#m-obs").value=m?(m.obsPadrao||""):OBS_HORAS;
  const box=$("#m-secoes"); box.innerHTML=""; ((m&&m.secoes)||[]).forEach(sc=>box.appendChild(secRow(sc)));
  $("#m-tipo").value=(m&&m.tipo)||"horas"; $("#m-objeto").value=m?(m.objeto||""):""; $("#m-intro").value=m?(m.intro||""):INTRO_SUST;
  $("#m-sem-per").value=(m&&m.semPor)||"semana"; $("#m-sem-bkon").checked=!(m&&m.semBacklog===false); $("#m-sem-txt").checked=!!(m&&m.textoLongo); $("#m-sem-txtt").value=m?(m.textoTitulo||""):"";
  $("#m-servico").value=m?(m.servico||""):""; $("#m-valor").value=m&&m.valorMensal?num2.format(m.valorMensal):""; $("#m-arq").value=m?(m.arquivoSufixo||""):""; $("#m-naorec").checked=!!(m&&m.naoRecorrente); $("#m-emailitem").value=m?(m.emailItem||""):"";
  $("#m-sem-tipo").value=m?(m.semTipo||""):"SUSTENTAÇÃO"; $("#m-sem-bk").value=m?(m.semBacklogTitulo||""):"OUTRAS SOLICITAÇÕES"; $("#m-sem-desc").value=m?(m.semDescricao||""):""; $("#m-sem-sub").value=m?(m.semSubtexto||""):"O Detalhamento e evolução das atividades podem ser acompanhadas pelo Chamado";
  const ib=$("#m-itens"); ib.innerHTML=""; ((m&&m.itensContrato)||[]).forEach(ic=>ib.appendChild(icRow(ic)));
  modoModelo();
  $("#btn-mod-del").hidden=!id||id===MODELO_PADRAO||!modelosDb[id];
  renderModelos();
}
$("#m-rateio").addEventListener("change",e=>{ $("#m-secoes-box").hidden=!e.target.checked; if(e.target.checked&&!$("#m-secoes").children.length){ $("#m-secoes").appendChild(secRow(null)); $("#m-secoes").appendChild(secRow(null)); } });
$("#m-tipo").addEventListener("change",()=>{ modoModelo(); const t=$("#m-tipo").value; if(t==="sustentacao" && !$("#m-itens").children.length) $("#m-itens").appendChild(icRow(null)); if(t!=="horas" && !editModId) $("#m-obs").value=OBS_SUST; });
$("#m-item-add").addEventListener("click",()=>$("#m-itens").appendChild(icRow(null)));
$("#m-itens").addEventListener("click",e=>{ const b=e.target.closest(".i-del"); if(b) b.closest(".ic-row").remove(); });
$("#m-sec-add").addEventListener("click",()=>$("#m-secoes").appendChild(secRow(null)));
$("#m-secoes").addEventListener("click",e=>{ const b=e.target.closest(".s-del"); if(b) b.closest(".sec-row").remove(); });
$("#mod-list").addEventListener("click",e=>{ const b=e.target.closest("[data-mid]"); if(b) editModelo(b.dataset.mid); });
$("#btn-novo-mod").addEventListener("click",()=>{ editModelo(null); $("#m-nome").focus(); });
$("#mod-form").addEventListener("submit",async e=>{
  e.preventDefault(); if(!db){ toast("Indisponível no momento."); return; }
  const v=s=>$(s).value.trim(); const nome=v("#m-nome"); if(!nome) return;
  const id=editModId||slug(nome).toLowerCase().slice(0,40)||uid();
  if(!editModId && MODELOS[id]){ toast("Já existe um modelo com este nome. Abra-o na lista para alterar."); return; }
  const idLinha=(usados,row,txt)=>{ let i=row.dataset.id||slug(txt).toLowerCase().slice(0,40)||uid(); while(usados[i]) i+="_2"; usados[i]=1; return i; };
  const tipo=$("#m-tipo").value, rateio=$("#m-rateio").checked; const uS={}, uI={};
  const secoes=rateio? [...$("#m-secoes").children].map(row=>{ const n=row.querySelector(".s-nome").value.trim(); if(!n) return null;
    return {id:idLinha(uS,row,n), nome:n, prefixo:row.querySelector(".s-pref").value.trim(), tomadorId:row.querySelector(".s-tom").value}; }).filter(Boolean) : [];
  const itensContrato = tipo==="sustentacao" ? [...$("#m-itens").children].map(row=>{ const n=row.querySelector(".i-nome").value.trim(); if(!n) return null;
    return {id:idLinha(uI,row,row.querySelector(".i-sig").value||n), nome:n, rotulo:row.querySelector(".i-rot").value.trim(), sigla:row.querySelector(".i-sig").value.trim(), consultor:row.querySelector(".i-cons").value.trim().toUpperCase(), dias:[...row.querySelectorAll(".i-d:checked")].map(x=>+x.value)}; }).filter(Boolean) : [];
  if(tipo==="sustentacao" && !itensContrato.length){ toast("Cadastre pelo menos um item do contrato."); return; }
  if(tipo==="horas" && rateio && secoes.length<2){ toast("O rateio precisa de pelo menos duas seções."); return; }
  const body={ nome, titulo:v("#m-titulo")||"DETALHAMENTO DE SERVIÇOS PRESTADOS", tipos:["REMOTO","PRESENCIAL"],
    minimo:{REMOTO:parseHoras($("#m-minrem").value), PRESENCIAL:parseHoras($("#m-minpre").value)},
    vencDia:Math.min(31,Math.max(1,parseInt($("#m-venc").value,10)||10)), rateio:tipo!=="horas"?false:rateio, secoes:tipo!=="horas"?[]:secoes, semTipo:v("#m-sem-tipo"), semPor:$("#m-sem-per").value, semBacklog:$("#m-sem-bkon").checked, textoLongo:$("#m-sem-txt").checked, textoTitulo:v("#m-sem-txtt"), servico:v("#m-servico"), valorMensal:parseMoney($("#m-valor").value), arquivoSufixo:v("#m-arq"), emailItem:v("#m-emailitem"), naoRecorrente:$("#m-naorec").checked, semBacklogTitulo:v("#m-sem-bk"), semDescricao:v("#m-sem-desc"), semSubtexto:v("#m-sem-sub"), tipo, itensContrato, objeto:$("#m-objeto").value, intro:$("#m-intro").value, obsPadrao:$("#m-obs").value, atualizadoEm:new Date().toISOString() };
  try{ await db.doc("modelos/"+id).set(body); editModelo(id); toast("Modelo salvo"); }catch(err){ toast(erroMsg(err,"Não foi possível salvar o modelo.")); }
});
$("#btn-mod-del").addEventListener("click",async e=>{
  const b=e.currentTarget; if(!editModId||editModId===MODELO_PADRAO) return;
  const uso=Object.values(clientes).filter(c=>c.modelo===editModId);
  if(uso.length){ toast("Em uso por "+uso.map(c=>c.nome).join(", ")+". Troque o modelo desses clientes antes."); return; }
  if(!confirmar2(b,"Confirmar exclusão","Excluir")) return; b.dataset.confirm=""; b.textContent="Excluir";
  try{ await db.doc("modelos/"+editModId).delete(); toast("Modelo excluído"); editModelo(null); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); }
});

/* ---------- Clientes ---------- */
function fillModeloSelect(){ $("#c-modelo").innerHTML=Object.entries(MODELOS).map(([k,m])=>`<option value="${esc(k)}">${esc(m.nome)}</option>`).join(""); }
function renderClientes(){
  const box=$("#client-list"); const q=($("#cli-busca").value||"").toLowerCase();
  const list=Object.values(clientes).filter(c=>!q||[c.nome,c.razaoSocial,c.cnpj,c.cidade,c.segmento].join(" ").toLowerCase().includes(q)).sort((a,b)=>(a.ativo===false)-(b.ativo===false)||a.nome.localeCompare(b.nome));
  if(!loaded){ box.innerHTML='<div class="card empty">Carregando clientes…</div>'; return; }
  if(!list.length){ box.innerHTML='<div class="card empty"><strong>Nenhum cliente</strong>'+(q?"Nenhum cadastro com esta busca.":"Preencha o formulário ao lado para cadastrar o primeiro.")+'</div>'; return; }
  box.innerHTML=list.map(c=>{ const n=relatorios.filter(r=>r.clienteId===c.id).length;
    return `<button type="button" class="client-item" data-id="${esc(c.id)}" aria-current="${c.id===editCliId}"><span><b>${esc(c.nome)}</b><small>${esc([c.segmento,c.cidade].filter(Boolean).join(" · ")||"—")}</small><small>${esc(c.cnpj||"CNPJ não informado")} · ${n} relatório${n===1?"":"s"}${c.ativo===false?" · Inativo":""}</small></span><span class="tag">${esc(c.fonte||"Interno")}</span></button>`; }).join("");
}
function editCliente(c){
  editCliId=c?c.id:null; const p=(s,v)=>{ $(s).value=v; }, t=k=>c?(c[k]||""):"";
  $("#cli-title").textContent=c?c.nome:"Novo cliente";
  p("#c-nome",t("nome")); p("#c-razao",t("razaoSocial")); p("#c-segmento",t("segmento")); p("#c-cidade",t("cidade")); p("#c-fonte",t("fonte")||"Interno"); p("#c-ativo",c&&c.ativo===false?"0":"1"); p("#c-sigla",t("sigla")); p("#c-cnpj",t("cnpj"));
  p("#c-contato",t("contato")); p("#c-servico",t("servico")); p("#c-taxa",c?(c.taxaHora?num2.format(c.taxaHora):""):"130,00");
  p("#c-modelo",t("modelo")||MODELO_PADRAO); p("#c-taxascons",taxasTxt(c));
  p("#c-obs",c?t("observacoes"):MODELOS[MODELO_PADRAO].obsPadrao);
  p("#c-contrato",t("contrato")); p("#c-codtrib",t("codTribNacional")||t("codigoServico")); p("#c-codnbs",t("codNBS")); p("#c-prazo",t("prazoEmissao"));
  p("#c-valormensal",c&&c.valorMensal?num2.format(c.valorMensal):""); p("#c-ctini",t("contratoInicio")); p("#c-ctparc",t("contratoParcelas")); p("#c-vencdia",t("vencDia")||"10"); p("#c-parcelas",t("parcelas")); p("#c-corte",t("diaCorte"));
  p("#c-corpo",c&&c.corpoNota!=null?c.corpoNota:CORPO_PADRAO); p("#c-docs",c&&c.documentos!=null?c.documentos:DOCS_PADRAO); p("#c-email",c&&c.emailModelo!=null?c.emailModelo:EMAIL_PADRAO); p("#c-emailcontato",t("emailContato"));
  $("#btn-cli-del").hidden=!c; $("#btn-cli-rel").hidden=!c;
  renderClientes();
}
$("#c-cnpj").addEventListener("input",e=>{ const d=e.target.value.replace(/\D/g,"").slice(0,14);
  e.target.value=d.replace(/^(\d{2})(\d)/,"$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/,"$1.$2.$3").replace(/\.(\d{3})(\d)/,".$1/$2").replace(/(\d{4})(\d)/,"$1-$2"); });
$("#c-modelo").addEventListener("change",e=>{ if(!editCliId) $("#c-obs").value=(MODELOS[e.target.value]||{}).obsPadrao||""; });
$("#cli-busca").addEventListener("input",renderClientes);
$("#client-list").addEventListener("click",e=>{ const b=e.target.closest("[data-id]"); if(b) editCliente(clientes[b.dataset.id]); });
$("#btn-novo-cli").addEventListener("click",()=>{ editCliente(null); $("#c-nome").focus(); });
$("#cli-form").addEventListener("submit",async e=>{
  e.preventDefault(); if(!db){ toast("Cadastro indisponível no momento."); return; }
  const v=s=>$(s).value.trim(); const nome=v("#c-nome"); if(!nome) return;
  const id=editCliId||slug(nome).toLowerCase().slice(0,40)||uid();
  if(!editCliId && clientes[id]){ toast("Já existe um cliente com este nome. Abra-o na lista para alterar."); return; }
  const body={ nome, razaoSocial:v("#c-razao"), segmento:v("#c-segmento"), cidade:v("#c-cidade"), fonte:$("#c-fonte").value, ativo:$("#c-ativo").value==="1", sigla:v("#c-sigla")||nome.split(" ")[0].toUpperCase(), cnpj:v("#c-cnpj"), contato:v("#c-contato"),
    servico:v("#c-servico"), taxaHora:parseMoney($("#c-taxa").value), taxasConsultor:parseTaxasTxt($("#c-taxascons").value),
    modelo:$("#c-modelo").value||MODELO_PADRAO, observacoes:$("#c-obs").value,
    contrato:v("#c-contrato"), codTribNacional:v("#c-codtrib"), codNBS:v("#c-codnbs"), prazoEmissao:v("#c-prazo"),
    valorMensal:parseMoney($("#c-valormensal").value), contratoInicio:$("#c-ctini").value, contratoParcelas:parseInt($("#c-ctparc").value,10)||0, vencDia:Math.min(31,Math.max(1,parseInt($("#c-vencdia").value,10)||10)), parcelas:v("#c-parcelas"), diaCorte:parseInt($("#c-corte").value,10)||0,
    corpoNota:$("#c-corpo").value, documentos:$("#c-docs").value, emailModelo:$("#c-email").value, emailContato:v("#c-emailcontato"), atualizadoEm:new Date().toISOString() };
  const prev=clientes[id]; if(prev&&prev.mapaImport) body.mapaImport=prev.mapaImport;
  try{ await db.doc("clientes/"+id).set(body); editCliId=id; $("#cli-title").textContent=nome; $("#btn-cli-del").hidden=false; $("#btn-cli-rel").hidden=false; renderClientes(); toast("Cliente salvo"); }
  catch(err){ toast(erroMsg(err,"Não foi possível salvar o cliente.")); }
});
$("#btn-cli-rel").addEventListener("click",()=>{ const c=clientes[editCliId]; if(!c) return; openEditor(blankReport(c)); show("editor"); });
$("#btn-cli-del").addEventListener("click",async e=>{
  const b=e.currentTarget; if(!editCliId) return;
  if(!confirmar2(b,"Confirmar exclusão (os relatórios ficam)","Excluir")) return; b.dataset.confirm=""; b.textContent="Excluir";
  try{ await db.doc("clientes/"+editCliId).delete(); toast("Cliente excluído"); editCliente(null); }catch(err){ toast(erroMsg(err,"Não foi possível excluir.")); }
});

/* ---------- Início ---------- */
fillModeloSelect();
const draft=store(DRAFT_KEY);
openEditor(draft && draft.itens && draft.cliente ? draft : blankReport(null));
if(draft && draft.itens && draft.cliente) dirty();
editCliente(null);
editModelo(null);
renderConsultores();
renderHist();

const porId = docs => Object.fromEntries(docs.map(d=>[d.id,{...d.dados,id:d.id}]));
const visivel = v => !$("#view-"+v).hidden;
const aoReceber = { // o que redesenhar quando cada coleção muda
  modelos(docs){ modelosDb=Object.fromEntries(docs.map(d=>[d.id,d.dados])); aplicarModelos(); const v=$("#c-modelo").value; fillModeloSelect(); $("#c-modelo").value=MODELOS[v]?v:MODELO_PADRAO; renderModelos(); updModeloHint(); renderItems(); renderModo(); renderSheet(); },
  clientes(docs){ clientes=porId(docs); },
  consultores(docs){ consultores=porId(docs); renderConsultores(); },
  config(docs){ const d=docs.find(x=>x.id==="fechamento"); cfgFech={...CFG_FECH_PADRAO, ...(d?d.dados:{})}; const e=docs.find(x=>x.id==="empresa"); rodapeNota=(e&&e.dados.rodapeNota)||SEM_RODAPE; },
  despesas(docs){ despesas=porId(docs); },
  fechamentos(docs){ fechamentos=porId(docs); fechOk=true; indexFech(); },
  relatorios(docs){ relatorios=docs.map(d=>({...d.dados,id:d.id})).filter(r=>r.cliente); }
};
function receber(mudancas){ // {colecao: [{id,dados}]} — só as coleções que mudaram
  if(encerrado) return;
  for(const c of Object.keys(aoReceber)) if(mudancas[c]) aoReceber[c](mudancas[c]);
  loaded=true; const m=mudancas;
  if(m.clientes) fillClienteSelect();
  if(m.clientes||m.relatorios||m.fechamentos||m.modelos) renderHist();
  if(m.clientes||m.relatorios) renderClientes();
  if(m.clientes) renderModelos();
  if(m.relatorios||m.consultores||m.clientes) renderRepasses();
  if(m.relatorios||m.fechamentos||m.despesas||m.config||m.modelos||m.clientes||m.consultores) renderFech();
  if(visivel("faturar")) renderFat();
  if(m.fechamentos||m.relatorios||m.modelos) syncEditor();
}
api.iniciar({
  aoReceber:m=>{ db=api; $("#db-banner").hidden=true; receber(m); },
  aoFalhar:msg=>{ if(encerrado) return; const b=$("#db-banner"); b.hidden=false; b.textContent=(db? "Não foi possível atualizar os dados: " : "O histórico não está disponível: ")+msg+(db? "" : " Você ainda pode preencher e baixar o relatório, mas ele não será salvo."); }
});

return {
  navegar,
  encerrar(){ encerrado=true; clearTimeout(draftTimer); cancelAnimationFrame(sheetRaf); window.removeEventListener("resize",fitSheet); api.encerrar(); }
};
}
