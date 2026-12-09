export const DESCRIPTION_TONES = Object.freeze({
  克制写实: '用具体的观察和节制的措辞描写空间与物件，呈现朴素的现场感。',
  悬疑不安: '用停顿和细微的感官变化积累悬念，让不安逐渐浮现。',
  阴森压迫: '用昏暗的光线、逼仄的空间和沉闷的声音表现压迫感。',
  温暖日常: '用柔和的光线、熟悉的声音和寻常的生活细节表现亲切感。',
  荒凉孤寂: '用空旷的空间、稀少的声音和漫长的停顿表现孤寂感。',
  庄严肃穆: '用空间的秩序、缓慢的叙述节奏和克制的声音表现庄重感。',
  诡异梦幻: '用模糊的光影、错位的感官印象和跳跃的叙述节奏表现梦境感。'
});

export function validDescriptionTone(value) {
  return typeof value === 'string' && Object.hasOwn(DESCRIPTION_TONES, value);
}

export function validDescriptions(list){return list===undefined||Array.isArray(list)&&list.length<=5000&&new Set(list.map(d=>d?.id)).size===list.length&&list.every(d=>d&&typeof d.id==='string'&&/^[\w-]{1,100}$/.test(d.id)&&(d.layer===undefined||Number.isSafeInteger(d.layer))&&typeof d.title==='string'&&d.title.length<=120&&typeof d.text==='string'&&d.text.length<=15000&&(d.generatedText===undefined||typeof d.generatedText==='string'&&d.generatedText.length<=15000)&&(d.model===undefined||typeof d.model==='string'&&d.model.length<=100)&&typeof d.overview==='string'&&d.overview.length<=12000&&['简洁','细致','详尽'].includes(d.length)&&validDescriptionTone(d.tone));}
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
