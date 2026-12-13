// Bound bytes as they arrive; Content-Length is optional and can be misleading.
export async function readJson(request,maxBytes=16000){
 const reader=request.body?.getReader();
 if(!reader)throw Error('Format permintaan tidak valid.');
 let size=0;const chunks=[];
 try{
  const declared=Number(request.headers.get('content-length'));
  if(declared>maxBytes)throw Error();
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes)throw Error();chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
  return value;
 }catch{try{await reader.cancel();}catch{}throw Error('Format permintaan tidak valid.');}
 finally{reader.releaseLock();}
}
