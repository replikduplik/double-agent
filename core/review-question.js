// Only a single, explicit request to explain a finding can carry a review
// across a user message. A question mark alone says nothing about the topic.
const english = [
  /^(?:(?:can|could|would) you )?(?:please )?(?:explain|clarify|elaborate on|expand on) (.+)$/,
  /^what does (.+) mean$/,
  /^what (?:is|do you mean by) (.+)$/,
  /^why is (.+) (?:important|a problem|a concern|a gap)$/,
];
const turkish = [
  /^(.+?) (?:(?:biraz|biraz daha|bir örnekle|daha detaylı) )?(?:açıklar mısın|açıklayabilir misin|açar mısın|açabilir misin|anlatır mısın|anlatabilir misin|örnekler misin|açıkla|anlat)$/,
  /^(.+) (?:ne demek|ne anlama geliyor|nedir|neden önemli|neden sorun|ne demek oluyor)$/,
  /^(.+)dan kastın ne$/,
];

function isFindingQuestion(normalized) {
  if (normalized.length > 240 || /[\r\n]/.test(normalized)) return false;
  const text = normalized.replace(/[?.!]$/, "").trim().replace(/[ \t]+/g, " ")
    .replace(/^(?:hocam|lütfen),? /, "").replace(/,? (?:hocam|lütfen|please)$/, "");
  if (/(?:^| )(?:and|then|also|or|another|other|ve|sonra|ardından|ayrıca|veya|başka|diğer|düzelt|çalıştır|commit|push|fix)(?: |$)/.test(text)) return false;
  for (const pattern of english) {
    const match = pattern.exec(text);
    if (match) return /^(?:[\p{L}\d-]+ ){0,5}findings?(?: #?\d+)?$/u.test(match[1]);
  }
  for (const pattern of turkish) {
    const match = pattern.exec(text);
    if (match) return /^(?:(?:[\p{L}\d-]+|#?\d+\.) ){0,5}bulgu(?:yu|su|sunu|lar|ları)?(?: #?\d+)?$/u.test(match[1]);
  }
  return false;
}

module.exports = { isFindingQuestion };
