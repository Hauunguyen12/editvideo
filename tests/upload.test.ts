import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {NextRequest} from "next/server";
process.env.VIBE_STORAGE_DIR=await mkdtemp(path.join(tmpdir(),"vibe-upload-test-"));
const {command}=await import("../src/server/media");
const {POST}=await import("../src/app/api/media/upload/route");
const {allowedMedia}=await import("../src/server/db");
function request(name:string,body:Uint8Array,origin="http://localhost:3000"){return new NextRequest("http://localhost:3000/api/media/upload?name="+encodeURIComponent(name),{method:"POST",headers:{host:"localhost:3000",origin,"content-type":"application/octet-stream"},body:body as BodyInit});}
test("dropped media streams to local storage, keeps original name, registers for playback, and does not overwrite duplicate names",async()=>{
 const source=path.join(process.env.VIBE_STORAGE_DIR!,"tone.wav");
 await command("ffmpeg",["-v","error","-y","-f","lavfi","-i","sine=duration=0.2",source]);
 const bytes=await readFile(source);
 const first=await POST(request("Giọng đọc.wav",bytes));assert.equal(first.status,201);const {asset:a}=await first.json();assert.equal(a.name,"Giọng đọc.wav");assert.equal(a.type,"audio");assert.ok(allowedMedia(a.localPath));assert.deepEqual(await readFile(a.localPath),bytes);
 const second=await POST(request("Giọng đọc.wav",bytes));assert.equal(second.status,201);const {asset:b}=await second.json();assert.notEqual(a.localPath,b.localPath);
});
test("invalid uploads leave no imported file and cross-origin requests are rejected",async()=>{
 const dir=path.join(process.env.VIBE_STORAGE_DIR!,"imports"),before=await readdir(dir);
 assert.equal((await POST(request("bad.mp4",new TextEncoder().encode("not media")))).status,400);
 assert.deepEqual(await readdir(dir),before);
 assert.equal((await POST(request("../escape.mp4",new Uint8Array([1])))).status,400);
 assert.equal((await POST(request("empty.wav",new Uint8Array()))).status,400);
 assert.equal((await POST(request("file.wav",new Uint8Array([1]),"https://example.com"))).status,400);
 assert.deepEqual(await readdir(dir),before);
});
