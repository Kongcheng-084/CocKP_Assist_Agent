import {addCompletedRun,textBlocks} from './auto-wall.mjs';
import { validateResult } from './ai-core.mjs';
import { startGuide } from './tutorial-guide.mjs';
import { modelFor, providerInfo } from './providers.mjs';

const C = window.KeeperCore;
const place = '候车室和售票台相邻，候车室的东侧是一扇木门。';
const clue = '售票台的账簿下压着一把旧钥匙。钥匙只能在午夜之后打开候车室侧门。';
const projects = new Map();
const tasks = new Map();
const pdf = new Map();
const listeners = new Set();
let current;
const exampleKey = 'sk-tutorial-example';
const savedKeys = new Set();
const models = {};
let activeProvider = 'openai', tested = false;

function settings(id=activeProvider) {
  const provider=providerInfo(id);
  return {provider:id,activeProvider,providerName:provider.name,model:modelFor({models},id),
    version:'新手教程',configured:savedKeys.has(id),proxy:'',dataDirectory:'仅使用本窗口的练习资料'};
}

function createProject(state) {
  current = crypto.randomUUID();
  const project = {...structuredClone(state), _projectId:current};
  projects.set(current, project);
  return structuredClone(project);
}

const startingProject = C.fromText(`# 候车室\n${place}\n\n# 售票台\n${clue}`, '雨夜车站.md');
Object.assign(startingProject, {view:'source', wall:'truth', players:'2–3 人', duration:'20 分钟', facts:[]});
createProject(startingProject);

const listTasks = () => Array.from(tasks.values(), run => ({
  ...run, title:run.input.title, stage:'模拟整理', total:1, done:Number(!!run.result),
  facts:run.result?.facts.length ?? 0, issues:run.result?.issues.length ?? 0
})).reverse();

function emitTasks() {
  for (const callback of listeners) callback(listTasks());
}

function startExtraction(spec) {
  const run = {...structuredClone(spec), id:crypto.randomUUID(), providerName:'模拟 AI',
    status:'running', at:new Date().toISOString(), policyVersion:4};
  const examples = [
    {category:'scene',title:'候车室',text:place,quote:place},
    {category:'clue',title:'售票台下的旧钥匙',text:'旧钥匙能打开候车室侧门，使用时间是午夜之后。',quote:clue}
  ];
  const facts = examples.flatMap(({quote, ...fact}) => {
    const source = run.input.blocks.find(block => block.text.includes(quote));
    return source ? [{...fact, nature:'source', entity_name:fact.title, sources:[{block_id:source.block_id,quote}]}] : [];
  });
  const result = validateResult({facts,issues:[],coverage:{processed_block_ids:run.input.blocks.map(block=>block.block_id),unreadable_block_ids:[]}},run.input,{local:true});
  tasks.set(run.id, run);
  emitTasks();
  setTimeout(() => {
    if (run.status !== 'running') return;
    Object.assign(run,{status:'completed',result});
    const state=projects.get(run.projectId);
    run.wall=addCompletedRun(state,run,textBlocks(state));
    emitTasks();
  },850);
  return {id:run.id};
}

window.keeperDesktop = {
  practice:true,wallProject:async id=>structuredClone(projects.get(id)),
  exampleKey,
  bootstrap: async () => ({state:structuredClone(projects.get(current))}),
  projects: async () => Array.from(projects.values(), state => ({
    id:state._projectId,title:state.title,sourceName:state.sourceName,players:state.players,
    duration:state.duration,facts:state.facts.length,updatedAt:state.updatedAt
  })),
  saveProject: async (id,state) => {projects.set(id,structuredClone(state));},
  createProject: async state => createProject(state),
  openProject: async id => {if (projects.has(id)) current=id;},
  settings: async id => settings(id),
  setKey: async (id,value) => {
    providerInfo(id);
    if(value!==exampleKey)throw Error('请使用教程提供的示例密钥。');
    savedKeys.add(id);
    tested=false;
  },
  saveSettings: async ({provider,model}) => {
    providerInfo(provider);
    models[provider]=model;
    activeProvider=provider;
    tested=false;
    return settings();
  },
  testConnection: async () => {
    if(!savedKeys.has(activeProvider))throw Error('请先安全保存示例密钥。');
    tested=true;
    return {ok:true,message:`${providerInfo(activeProvider).name} 模拟连接成功。`};
  },
  extractionJobs: async () => listTasks(),
  extractionJob: async id => structuredClone(tasks.get(id)),
  onExtractionChanged: fn => {listeners.add(fn);return ()=>listeners.delete(fn);},
  startExtraction: async spec => startExtraction(spec),
  stopExtraction: async id => {const run=tasks.get(id);if(run?.status==='running'){run.status='paused';emitTasks();}},
  resumeExtraction: async () => {throw Error('演示请重新开始提取。');},
  pdfGet: async (store,key) => structuredClone(pdf.get(store+':'+key)),
  pdfPut: async (store,item) => {pdf.set(store+':'+(item.key||item.id),structuredClone(item));},
  beginPdfDraft: async () => {},
  endPdfDraft: async () => {},
  onClose: () => {},
  history: async () => []
};

await import('./desktop-bootstrap.mjs');
startGuide({
  finished:()=>listTasks().some(task=>task.status==='completed'),
  connection:()=>({saved:savedKeys.has('deepseek'), tested:tested&&activeProvider==='deepseek'})
});
