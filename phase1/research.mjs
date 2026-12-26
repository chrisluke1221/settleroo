// Fixed answer sets prevent raw routes, identifiers or form values entering the survey.
export const topics={
 welcome:['How do you manage shared bills today?',['Spreadsheet','Messages','Another app','By hand','Just starting']],
 setup:['What takes the most time?',['Collecting bills','Checking dates','Splitting costs','Explaining shares','Following up']],
 import:['Did the import get the details right?',['All correct','I edited a field','I started over']],
 statement:['How easy was your first statement?',[]],
 return:['Would you use Settleroo again next billing cycle?',['Yes','Maybe','No']],
 general:['How is Settleroo working for you?',['Getting started','Bills','Statements','Payments','Something else']]
}
export const stages={welcome:'Getting started',home:'Home setup',residents:'Residents',bill:'Bills',review:'Split review',statement:'Statement',account:'Account',overview:'Homes'}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function research(req,db,input){
 const founder=new URL(req.url).pathname==='/api/founder'
 const invalid=()=>reply({error:'Check your feedback and try again.'},422)
 let action=req.method==='GET'?(founder?'dashboard':'status'):input?.action
 let value={}
 if(req.method==='POST'){
   if(founder){
     if(action!=='review'||typeof input.reviewed!=='boolean'||typeof input.id!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.id))return invalid()
     value={id:input.id,reviewed:input.reviewed}
   }else if(action==='submit'||action==='skip'){
     const {topic,stage,rating=null,answer=null,consent=false}=input
     if(!Object.hasOwn(topics,topic))return invalid()
     value={topic}
     if(action==='submit'){
       const message=typeof input.message==='string'?input.message.trim():''
       if(!Object.hasOwn(stages,stage)||typeof consent!=='boolean'||message.length>700||
         (answer!==null&&!topics[topic][1].includes(answer))||
         (rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5))||
         !(message||answer||rating))return invalid()
       if(/@|https?:\/\/|\d[\d .()-]{7,}\d|[a-f0-9]{32}/i.test(message))return reply({error:'Remove contact details, numbers, private links and codes from your message.'},422)
       value={topic,stage,rating,answer,message,consent}
     }
   }else if(action==='optin'&&input.consent===true)value={consent:true}
   else if(action!=='withdraw')return invalid()
 }
 const data=await db.research(action,value)
 if(data?.limited)return reply({error:'Daily response limit reached. Try again tomorrow.'},429)
 return reply(data)
}
