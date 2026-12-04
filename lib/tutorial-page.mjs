export function tutorialPage(html) {
  return html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-keeper-tutorial>')
    .replace(/^\s*<script defer src="lightless-data\.js"><\/script>/m,'')
    .replace('src="desktop-bootstrap.mjs"','src="tutorial-bootstrap.mjs"')
    .replace('</head>','<link rel="stylesheet" href="tutorial-guide.css"></head>');
}
