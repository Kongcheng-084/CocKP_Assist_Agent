import './character-data.js';
const K=globalThis.KeeperCharacters;
export function statsHtml(f,esc){const rows=K.visibleStats(f);return rows.length?'<div class="character-stat-groups">'+K.sections.map(s=>{const list=rows.filter(r=>r.section===s);return list.length?'<section><h4>'+s+'</h4><table class="character-stats"><tbody>'+list.map(r=>'<tr><th scope="row">'+esc(r.label)+'</th><td>'+esc(r.value)+'</td></tr>').join('')+'</tbody></table></section>':'';}).join('')+'</div>':'';}
export function factDetailsHtml(fact, esc, bodyHtml) {
 const stats = statsHtml(fact, esc);
 if (!stats) return bodyHtml;
 return `<div class="character-detail">
   <div class="character-detail-text" role="region" aria-label="事实正文" tabindex="0">${bodyHtml}</div>
   <section class="character-detail-stats" aria-label="属性与数值" tabindex="0">
     <p class="character-detail-heading">属性与数值</p>
     ${stats}
   </section>
 </div>`;
}
export function characterFields(f,esc,prefix='edit'){return '<div class="form-row" id="'+prefix+'-character-fields" '+(f.category==='npc'?'':'hidden')+'><label for="'+prefix+'-character">人物分组</label><select id="'+prefix+'-character">'+Object.entries(K.types).map(([k,v])=>'<option value="'+k+'" '+(K.type(f)===k?'selected':'')+'>'+v+'</option>').join('')+'</select></div><div class="form-row"><label for="'+prefix+'-stats">属性与数值</label><textarea id="'+prefix+'-stats" class="stats-editor" placeholder="属性 | STR | 60&#10;技能 | 侦查 | 45%&#10;战斗 | 斗殴伤害 | 1D3+1D4">'+esc(K.statsText({...f,stats:K.visibleStats(f)}))+'</textarea><small class="muted">每行：分组 | 名称 | 数值。分组可用：'+K.sections.join('、')+'。</small></div>';}
