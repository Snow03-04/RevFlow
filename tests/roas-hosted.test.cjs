process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='test-only';
require('../scripts/register-ts.cjs');
const test=require('node:test'),assert=require('node:assert/strict');
const {memoryDb}=require('./helpers/memory-db.cjs');
const {projectHostedRoas}=require('../src/lib/trackers/roas-hosted.ts');
const projections=require('../src/lib/trackers/roas-import.ts');

test('Ordinary hosted updates use the existing recent decision window in the account timezone',async t=>{
 const db=memoryDb({settings:[{user_id:'u',timezone:'Europe/Lisbon'}]});
 t.mock.method(require('../src/lib/date.ts'),'todayYmd',zone=>{assert.equal(zone,'Europe/Lisbon');return '2027-01-02';});
 const calls=[];
 t.mock.method(projections,'projectRoasDecisionDays',async (...args)=>{calls.push(args.slice(1));return 12;});
 t.mock.method(projections,'projectRoasMonth',async()=>{throw Error('Unexpected full month');});
 assert.equal(await projectHostedRoas(db,'u',{}),12);
 assert.deepEqual(calls,[['u','2027-01-02']]);
 await assert.rejects(projectHostedRoas(db,'foreign',{}));
});
test('Explicit historical repairs honor bounded dates and preserve cost-only semantics',async t=>{
 const db=memoryDb(),calls=[];
 t.mock.method(projections,'projectRoasMonth',async (...args)=>{calls.push(args.slice(1));return 7;});
 await projectHostedRoas(db,'u',{year:2026,month:11,from:'2026-11-08',to:'2026-11-14',costsOnly:true});
 await projectHostedRoas(db,'u',{year:2026,month:8,costsOnly:true});
 assert.deepEqual(calls,[['u',2026,11,{fromDay:8,toDay:14,costsOnly:true}],['u',2026,8,{fromDay:1,toDay:31,costsOnly:true}]]);
 for(const payload of [{year:2026,month:2,to:'2026-02-29'}, {year:2026,month:11,from:'2026-10-31'},
  {year:2026,month:11,from:'2026-11-12',to:'2026-11-01'}, {year:2026,month:13}, {from:'2026-11-01'}])
  await assert.rejects(projectHostedRoas(db,'u',payload));
 assert.equal(calls.length,2);
});
