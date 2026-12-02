export function cardLayer(card) {
  return Number.isSafeInteger(card?.layer) ? card.layer : 0;
}

export function readLayer(input, inherit = false) {
  if (inherit && !input.validity.badInput && input.value === '') return undefined;
  if (!Number.isSafeInteger(input.valueAsNumber)) throw Error('叠放高度请填写整数。');
  return input.valueAsNumber;
}

export function layerField(id, card, disabled = false) {
  return `<div class="form-row"><label for="${id}">叠放高度</label><input id="${id}" type="number" step="1" value="${cardLayer(card)}" required ${disabled ? 'disabled' : ''}><small class="muted">数值越大越靠上。同高度时，后添加的卡片在上。</small></div>`;
}

// Both backing arrays append on creation. Stable sorting keeps placement order
// for ties, including legacy cards with no explicit layer.
export function cardsBackToFront(cards, getLayer = cardLayer) {
  return cards.map(card => ({card, layer: getLayer(card)}))
    .sort((a, b) => a.layer - b.layer)
    .map(entry => entry.card);
}

export function wallStackRanks(cards) {
  return new Map(cardsBackToFront(cards).map((card, i) => [card.id, i + 1]));
}

export function mapCardsBackToFront(map, sourceFor) {
  return cardsBackToFront(map.nodes, node => node.layer ?? cardLayer(sourceFor(node)));
}
