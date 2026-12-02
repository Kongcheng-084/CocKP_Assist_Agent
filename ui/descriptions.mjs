export function validDescriptions(list){return list===undefined||Array.isArray(list)&&list.length<=5000&&new Set(list.map(d=>d?.id)).size===list.length&&list.every(d=>d&&typeof d.id==='string'&&/^[\w-]{1,100}$/.test(d.id)&&(d.layer===undefined||Number.isSafeInteger(d.layer))&&typeof d.title==='string'&&d.title.length<=120&&typeof d.text==='string'&&d.text.length<=15000&&(d.generatedText===undefined||typeof d.generatedText==='string'&&d.generatedText.length<=15000)&&(d.model===undefined||typeof d.model==='string'&&d.model.length<=100)&&typeof d.overview==='string'&&d.overview.length<=12000&&['简洁','细致','详尽'].includes(d.length)&&['克制写实','悬疑不安','阴森压迫'].includes(d.tone));}
export function newDescription() {
  return {id:crypto.randomUUID(), title:'', text:'', layer:0, overview:'', tone:'克制写实', length:'细致'};
}

export function saveDescription(state, draft) {
  const card = {...draft, title:draft.title.trim(), text:draft.text.trim()};
  if (!card.title || !card.text) throw Error('标题和内容都需要填写。');
  if (!validDescriptions([card])) throw Error('描述卡片的内容或叠放高度无效。');
  const list = state.descriptions ??= [];
  const index = list.findIndex(item => item.id === card.id);
  if (index >= 0) list[index] = card;
  else {
    if (list.length >= 5000) throw Error('描述数量已达上限。');
    list.push(card);
  }
  return card;
}
