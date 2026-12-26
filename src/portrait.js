const faces=new Map();
function assistantPortrait(){
  if(faces.has("bot"))return faces.get("bot");
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=24;
  const ctx=canvas.getContext("2d");
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
  const ink="#183368",blue="#2963f5",light="#8fbaff",teal="#64f3df";
  rect(11,4,2,4,ink);rect(10,2,4,3,blue);rect(11,2,2,1,light);
  rect(5,6,14,14,ink);rect(3,8,18,10,ink);rect(1,11,22,5,ink);
  rect(2,12,20,3,light);rect(5,7,14,12,blue);rect(4,9,16,8,blue);
  rect(6,7,12,1,light);rect(6,10,12,7,"#fff");rect(5,11,14,5,"#fff");
  rect(7,11,10,5,ink);rect(6,12,12,3,ink);
  rect(8,12,2,3,teal);rect(14,12,2,3,teal);
  rect(7,20,3,2,ink);rect(14,20,3,2,ink);
  const markup=`<img class="assistant-face" alt="" src="${canvas.toDataURL()}">`;
  faces.set("bot",markup);
  return markup;
}
function avatar(id){
  if(faces.has(id))return faces.get(id);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=24;
  const ctx=canvas.getContext('2d');
  const i=Number(id.replace(/\D/g,''))%7;
  const [bg,hair,shine,shirt]=[
    ['#dde7ff','#172c57','#385384','#336ef2'],['#d6eaff','#42302e','#835640','#4588ef'],
    ['#ffedc6','#1d2e45','#344765','#fcad3f'],['#ccf0ee','#57382d','#996040','#1eb39c'],
    ['#dbedfa','#262b3a','#424e6d','#5793f6'],['#f9e3ed','#3a2335','#70465c','#c76c91'],
    ['#ffdfcc','#342826','#694332','#fc7047']
  ][i];
  const skin=i%3===1?'#ffdab9':'#ffce9f', shade='#e39a70';
  function box(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(x,y,w,h);}
  box(0,0,24,24,bg);
  if(i===1||i===5){box(4,8,16,11,hair);box(8,1,7,5,hair);box(7,4,10,2,shirt);}
  box(7,4,10,14,hair);box(5,6,14,9,hair);box(6,5,12,7,hair);
  box(8,19,8,4,shirt);box(5,20,14,4,shirt);box(3,22,18,3,shirt);
  box(10,16,4,4,shade);box(10,19,4,2,skin);box(6,11,12,5,skin);box(5,12,14,3,skin);
  box(7,8,10,9,skin);box(8,15,8,3,skin);box(9,17,6,2,skin);
  box(6,6,12,3,hair);box(7,5,9,1,shine);
  if(i===6||i===3){box(4,6,4,4,hair);box(8,3,3,4,hair);box(13,3,3,4,hair);box(11,8,2,2,hair);box(15,8,2,3,hair);}
  else if(i%2){box(7,8,2,3,hair);box(9,8,3,2,hair);box(14,8,3,2,hair);}
  else{box(7,9,4,1,hair);box(7,10,1,2,hair);box(16,8,1,3,hair);box(12,3,4,2,hair);}
  box(9,12,1,2,hair);box(14,12,1,2,hair);box(7,14,2,1,'#f39883');box(15,14,2,1,'#f39883');box(11,16,2,1,'#a34e44');
  if(i===0||i===4){
    for(const x of [7,13]){box(x,11,4,1,hair);box(x,14,4,1,hair);box(x,12,1,2,hair);box(x+3,12,1,2,hair);}
    box(11,12,2,1,hair);
  }
  box(7,19,2,2,'#ffffff');box(9,21,2,1,'#ffffff');box(15,19,2,2,'#ffffff');box(13,21,2,1,'#ffffff');
  const out=`<img class="face" alt="" src="${canvas.toDataURL()}">`;
  faces.set(id,out);
  return out;
}
