// Run with node backend/scripts/checkHealthSpace.cjs. No network or database required.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const routes = {};
const router = {};
for (const method of ['get','post','put','delete','patch']) {
  router[method] = (url,...handlers) => { routes[method + url] = handlers; };
}
const schema = class { index() {} };
schema.Types = { ObjectId: String };
const docs = [];
let saved;
const User = {
  findById: () => ({select: () => ({lean: async () => ({medicalTimeline:[]})})}),
  findByIdAndUpdate: (id, changes) => {
    saved = changes.$set;
    return { select: async () => ({_id:id,toObject:()=>({})}) };
  }
};
function model(key, data) {
  return {
    find(query) {
      assert.deepEqual(query,{[key]:'a'});
      return { select(){return this;}, sort(){return this;}, limit(n){this.n=n;return this;},
        populate(){return this;}, lean(){return data.slice(0,this.n);} };
    },
    countDocuments: () => data.length,
  };
}
const imports = {
  express:{ Router:()=>router },
  '../middleware/auth':{verifyTokenWithRole: roles => roles},
  '../models/User': User,
  '../models/Appointment':model('userId',Array.from({length:55},(_,i)=>({_id:'a'+i,date:new Date(100000-i)}))),
  '../models/Prescription':model('patientId',[{_id:'p',createdAt:new Date(200000),medicines:[{name:'Sample'}]}]),
  '../models/LabReport':model('patientId',[{_id:'l',createdAt:new Date(300000),testName:'Test'}]),
  mongoose:{Schema:schema,models:{},isValidObjectId:()=>true,model:()=>({
    create: async body => {docs.push(body);return {_id:'file'};},
    findOne: query => ({select:async()=>docs.find(d=>d.owner===query.owner)}),
  })},
};
for (const file of ['healthRoutes','userRoutes']) {
  const source=fs.readFileSync(path.resolve(__dirname,'../routes/'+file+'.js'),'utf8');
  new Function('require','module',source)(id=>imports[id]||{}, {});
}
async function run(key, query={}, body={}, id='a') {
  const req={user:{id,role:'patient'},params:{userId:'a',id:'file'},body,query};
  const res={statusCode:200,set(){},status(n){this.statusCode=n;return this;},
    sendStatus(n){this.statusCode=n;},json(value){this.body=value;}};
  await routes[key].at(-1)(req,res);
  return res;
}
const timeline='get/timeline/:userId';
test('patient history owner check',async()=>{
  assert.deepEqual(routes[timeline][0],['patient']);
  assert.equal((await run(timeline,{}, {},'b')).statusCode,403);
});
test('mixed timeline and prescription summary',async()=>{
  const {body}=await run(timeline);
  assert.equal(body.pagination.total,57);
  assert.equal(body.events[0].referenceId,'l');
  assert.equal(body.events[1].subtitle,'Sample');
});
test('visits beyond the former cap',async()=>{
  const {body}=await run(timeline,{page:3,filter:'appointments'});
  assert.equal(body.events.length,15);
  assert.equal(body.pagination.pages,3);
});
test('invalid page',async()=>assert.equal((await run(timeline,{page:0})).statusCode,400));
test('uploads reject missing images',async()=>assert.equal((await run('post/documents')).statusCode,400));
test('synthetic document restricted to owner',async()=>{
  const image=Buffer.from([255,216,255,...Array(20).fill(0),255,217]).toString('base64');
  assert.equal((await run('post/documents',{}, {name:'example',image,type:'lab'})).statusCode,201);
  assert.equal((await run('get/documents/:id')).body.image,image);
  assert.equal((await run('get/documents/:id',{},{},'b')).statusCode,404);
});
test('profile partial updates preserve sibling fields',async()=>{
  await run('put/profile',{}, {address:{street:' Test '},emergencyContact:{phone:'9999999999'},bloodGroup:'O+'});
  assert.deepEqual(saved,{'address.street':'Test','emergencyContact.phone':'9999999999',bloodGroup:'O+'});
});
