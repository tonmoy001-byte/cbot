import test from "node:test"; import assert from "node:assert/strict";
import * as C from "../src/lib/complete";
test("plugs gated, no fake send",()=>{const p=C.credentialPlugs({});assert.ok(p.every(x=>!x.configured));
 assert.equal(C.gatedAdapter("meta",{}).status,"not_configured");assert.equal(C.gatedAdapter("meta",{}).sent,false);
 assert.equal(C.salesReport({amountBdt:100,messengerId:"m1",orderedAt:0},8*86400_000,{}).status,"rejected");
 const full=C.credentialPlugs({META_PAGE_ID:"1",PAGE_ACCESS_TOKEN:"t",META_APP_SECRET:"s",META_WEBHOOK_VERIFY_TOKEN:"v",BKASH_APP_KEY:"k",BKASH_APP_SECRET:"s",BKASH_MERCHANT_USERNAME:"u",BKASH_MERCHANT_PASSWORD:"p",STEADFAST_API_KEY:"k",STEADFAST_SECRET_KEY:"s",CALL_PROVIDER_NAME:"c",CALL_PROVIDER_API_KEY:"k",CALL_FROM_NUMBER:"01",SMS_API_KEY:"k",SMS_SENDER_ID:"CBOT",STORAGE_BUCKET:"b",STORAGE_ACCESS_KEY_ID:"k",STORAGE_SECRET_ACCESS_KEY:"s"});
 for(const id of ["meta","bkash","courier","telephony","sms","storage"]) assert.equal(full.find(x=>x.id===id)?.configured,true,id);});
test("channel + whatsapp risk",()=>{assert.equal(C.validateChannel(C.defaultChannel("p1")).ok,true);
 assert.equal(C.whatsappMode("qr").banRisk,true);assert.equal(C.whatsappMode("official").banRisk,false);});
test("inbox claim auto-return labels debounce",()=>{const t=C.claimThread({id:"1",status:"unread",mode:"ai",lastCustomerAt:0,labels:[]},"a1",0);
 assert.equal(C.autoReturn(t,3600_000).returned,true);assert.deepEqual(C.setLabels(t,["vip","vip"]).labels,["vip"]);
 assert.equal(C.debounceBatch([{at:0}],15000,15000).due,true);});
test("shop coupon config funnel plan carts stock",()=>{
 assert.equal(C.applyCoupon(1000,60,{code:"X",kind:"percent",value:10,active:true}).total,960);
 assert.equal(C.applyCoupon(1000,60,{code:"X",kind:"free-delivery",value:0,active:true}).total,1000);
 const s:C.ShopConfig={slug:"demo-shop",open:true,look:"minimal",color:"#123456",heroPhotos:[],sections:[],pages:{about:"",delivery:"",returns:""},reviews:[{name:"A",text:"ok",approved:true}]};
 assert.equal(C.validateShop(s).ok,true);assert.equal(C.approvedReviews(s).length,1);
 assert.equal(C.shopFunnel({visitors:110,viewed:50,cart:20,ordering:10,ordered:5,ownVisits:10}).orderedPct,5);
 assert.equal(C.shopPlan({},0).freeShopKeepsRunning,true);
 assert.equal(C.abandonedCarts([{id:"1",phone:"01",amountBdt:500,at:0}],7200_000).length,1);
 assert.equal(C.stockNotifyDue([{productId:"p1",phone:"01",at:0}],{p1:3}).length,1);});
test("import setup whatsapp-billing statement credit-stop",()=>{
 assert.equal(C.parseProductCsv("sku,name,price,stock\nA,Thing,100,2").products[0].priceBdt,100);
 assert.equal(C.setupService().needsPassword,false);
 assert.equal(C.whatsappBilling(2,3).totalBdt,6000);
 const st=C.usageStatement([{at:0,customerId:"c1",type:"reply",credits:2}],0,86400_000);assert.equal(st.totalTaka,2);
 assert.deepEqual(C.creditStop(0),{agentReplies:false,dashboard:true,inbox:true,orders:true,shop:true,teamManual:true});});
test("analytics health rollback profit broadcast leads booking",()=>{
 assert.equal(C.analyticsDetail({messages:10,agentReplies:8,teamReplies:2,resolvedAlone:7,chats:10,firstReplySecs:[10,20],hours:[0,5]}).peakHour,1);
 assert.equal(C.answerHealth([{grounded:true,priceCorrect:true,disclosed:true,handoverWorks:true}]).score,100);
 assert.equal(C.rollbackInstruction([{version:1,status:"archived"},{version:2,status:"published"}],1).ok,true);
 assert.equal(C.profitReport([{qty:2,priceBdt:500,unitCostBdt:300}],100).netBdt,300);
 assert.equal(C.broadcastOfferHonored({kind:"discount",text:"",offerCode:"EID10"},"Use EID10"),true);
 assert.equal(C.leadsExport([{phone:"017",createdAt:0,stage:"new"}],{from:0,to:1,phoneOnly:true}).csvSafePhone("017"),'"017"');
 assert.equal(C.bookingSearch([{name:"Rahim",phone:"01",code:"B1"}],"rah").length,1);});
test("knowledge invite announcements feedback widget domain call",()=>{
 assert.equal(C.knowledgeFile("a.txt",100).ok,true);assert.equal(C.knowledgeFile("a.exe",100).ok,false);
 const inv=C.teamInvite("A@B.com","Inbox",{});assert.equal(inv.delivery.status,"not_configured");assert.ok(inv.tokenHash.length===64);
 assert.equal(C.unreadAnnouncements([{id:"1",active:true}],[]).length,1);
 assert.equal(C.feedbackAttachment("voice",100,"audio/mpeg").ok,true);
 assert.equal(C.widgetDomainAllowed("https://shop.example.com",["example.com"]),true);
 assert.equal(C.callOutcome("answered",{}).recording.status,"not_configured");});
