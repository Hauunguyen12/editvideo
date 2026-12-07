import assert from 'node:assert/strict';
const base='http://127.0.0.1:3000',created:string[]=[];
async function request(method:string,path:string,body?:unknown){return fetch(base+path,{method,headers:{'Content-Type':'application/json',Origin:base},body:body?JSON.stringify(body):undefined});}
async function create(body:object){const r=await request('POST','/api/projects',body);assert.equal(r.status,201);const p=await r.json();created.push(p.id);return p;}
async function get(id:string){const r=await request('GET','/api/projects?id='+id);assert.equal(r.status,200);return r.json();}
try{
 const root=await create({title:'Hierarchy API smoke'});
 root.assets=[{id:'fixture',name:'Fixture',localPath:'C:/fixture.mp4',duration:3,type:'video',tag:'BODY'}];root.clips=[{id:'clip',assetId:'fixture',trackId:'V1',order:0,sourceStart:0,sourceEnd:3,timelineStart:0,speed:1,volume:1,transitionOut:{type:'none',duration:0}}];
 assert.equal((await request('PUT','/api/projects',root)).status,200);
 const child=await create({title:'Variation',parentId:root.id,inherit:true});assert.equal(child.clips.length,1);assert.equal(child.assets[0].id,'fixture');
 child.clips[0].speed=1.5;assert.equal((await request('PUT','/api/projects',child)).status,200);assert.equal((await get(root.id)).clips[0].speed,1);
 const grandchild=await create({title:'Short variation',parentId:child.id});
 assert.equal((await request('PUT','/api/projects',{...root,parentId:grandchild.id})).status,400);
 const copy=await create({title:'Copy',parentId:root.id,sourceId:child.id});assert.equal(copy.clips[0].speed,1.5);
 assert.equal((await request('DELETE','/api/projects?id='+child.id)).status,200);assert.equal((await get(grandchild.id)).parentId,root.id);
 const list=await (await request('GET','/api/projects')).json();assert.equal(list.find((p:{id:string})=>p.id===grandchild.id).parentId,root.id);
 assert.equal((await request('GET','/editor/'+grandchild.id)).status,200);assert.equal((await request('GET','/editor/missing-project')).status,404);
 console.log('Project API passed: creation, inheritance, isolated timeline edits, duplicate, cycle rejection, deletion/reparenting, editor URLs and 404.');
}finally{for(const id of created.reverse())await request('DELETE','/api/projects?id='+id);}
