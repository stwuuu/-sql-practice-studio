const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const write = (name,text,flag='w') => fs.writeFileSync(path.join(__dirname,name),text,{flag});
const files = ['sqlite','engine','data','diagnostics','ai','runmode','mode','caret','completion','app'];

if(process.argv.includes('--icons')){
  const lucide=require('lucide');
  const icons={};
  for(const name of 'PanelLeft Maximize2 Minimize2 ChevronDown Ellipsis TextCursorInput Moon Sun Play ListRestart Minus Plus Table2 Network BookOpen Monitor FileText CheckCheck ArrowRight CircleAlert Database GraduationCap AlignLeft History Check X Sparkles Settings2 ListOrdered BookmarkCheck MessagesSquare PencilLine Paperclip Copy ClipboardCheck CornerDownLeft Trash2'.split(' ')){
    icons[name]=lucide[name].map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).map(([k,v])=>`${k}="${v}"`).join(' ')}/>`).join('');
  }
  write('icons.json',JSON.stringify(icons));
  return;
}
let html=read('shell.html').replace('/*THEME*/',()=>['original','studio','selection','tutor'].map(n=>read(n+'.css')).join('\n'));
for(const name of files){
  let code=read(name+'.js');
  if(name==='app'){
    code=code.replace('/* STUDIO */',()=>`Object.assign(glyphs,${read('icons.json')});\n`+
      ['cases','portrait','studio','selection','tutor'].map(n=>read(n+'.js')).join('\n'));
  }
  new (require('node:vm').Script)(code,{filename:name+'.js'});
  html=html.replace(`<!-- ${name} -->`,()=>`<script>${code.replace(/<\/script/gi,'<\\/script')}</script>`);
}
write('../index.html',html);
console.log('Built offline HTML',Buffer.byteLength(html),'bytes');
