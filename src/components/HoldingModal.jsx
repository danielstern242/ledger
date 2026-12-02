import { useState } from "react";
import { Field, Modal, inputStyle } from "./ui.jsx";
import { fmtNum } from "../lib/format.js";

export function HoldingModal({holding,accounts=[],defaultAccount="",onClose,onSave}) {
  const today=new Date().toLocaleDateString("en-CA");
  const [ticker,setTicker]=useState(holding?.ticker||"");
  const [shares,setShares]=useState(holding?.shares??"");
  const [costBasis,setCostBasis]=useState(holding?.costBasis??"");
  const [price,setPrice]=useState(holding?.price??"");
  const [purchaseDate,setPurchaseDate]=useState(holding?.purchaseDate||"");
  const [account,setAccount]=useState(holding?holding.account||"":defaultAccount);
  const [isNewBuy,setIsNewBuy]=useState(true);
  const [buyDate,setBuyDate]=useState(today);
  const [err,setErr]=useState(null);

  const sharesUp = !!holding && parseFloat(shares) > holding.shares;

  const submit=()=>{
    if(!ticker.trim()) return setErr("Ticker required");
    const s=parseFloat(shares),c=parseFloat(costBasis),p=parseFloat(price);
    if(isNaN(s)||s<=0) return setErr("Shares must be > 0");
    if(isNaN(c)||c<0) return setErr("Cost basis must be ≥ 0");
    if(isNaN(p)||p<0) return setErr("Price must be ≥ 0");

    // Track add-on purchases so the value chart can tell new money from gains.
    let adds=[...(holding?.adds||[])];
    if(holding){
      const delta=s-holding.shares;
      if(delta>0&&isNewBuy){
        const addCostTotal=s*c-holding.shares*holding.costBasis;
        const per=addCostTotal>0?addCostTotal/delta:p;
        adds.push({date:buyDate||today,shares:delta,cost:per});
      } else if(delta<0){
        // Shares sold: trim recorded add-ons newest-first so they never exceed the position.
        adds.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
        let toRemove=-delta;
        while(toRemove>0&&adds.length){
          const lastAdd=adds[adds.length-1];
          if(lastAdd.shares<=toRemove){toRemove-=lastAdd.shares;adds.pop();}
          else{adds[adds.length-1]={...lastAdd,shares:lastAdd.shares-toRemove};toRemove=0;}
        }
      }
    }
    onSave({...(holding||{}),ticker:ticker.trim().toUpperCase(),shares:s,costBasis:c,price:p,
      purchaseDate:purchaseDate||null,dateManual:(purchaseDate||null)!==(holding?.purchaseDate||null)?!!purchaseDate:holding?.dateManual,account:account.trim()||undefined,adds,lastUpdated:new Date().toISOString().slice(0,10)});
  };

  return (
    <Modal title={holding?"Edit holding":"Add holding"} onClose={onClose}>
      <Field label="Ticker">
        <input value={ticker} onChange={e=>setTicker(e.target.value)} placeholder="AAPL"
          style={{...inputStyle,fontFamily:"JetBrains Mono",textTransform:"uppercase"}} autoFocus={!holding} disabled={!!holding}/>
      </Field>
      <Field label="Shares">
        <input value={shares} onChange={e=>setShares(e.target.value)} type="number" step="any"
          style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
      </Field>
      {sharesUp&&(
        <div style={{margin:"-4px 0 14px",padding:"10px 12px",borderRadius:8,background:"var(--accent-dim)",border:"1px solid var(--accent-bd)"}}>
          <label style={{display:"flex",alignItems:"center",gap:8,fontSize:12,color:"var(--text-2)",cursor:"pointer"}}>
            <input type="checkbox" checked={isNewBuy} onChange={e=>setIsNewBuy(e.target.checked)}/>
            Record +{fmtNum(parseFloat(shares)-holding.shares,4).replace(/\.?0+$/,"")} shares as a new purchase
          </label>
          {isNewBuy?(
            <div style={{display:"flex",alignItems:"center",gap:8,marginTop:8,fontSize:12,color:"var(--text-3)"}}>
              Bought on
              <input type="date" value={buyDate} max={today} onChange={e=>setBuyDate(e.target.value)}
                style={{...inputStyle,width:"auto",padding:"5px 8px",fontFamily:"JetBrains Mono",fontSize:12}}/>
            </div>
          ):(
            <div style={{marginTop:6,fontSize:11,color:"var(--text-4)"}}>Treated as a correction, not shown as a purchase on the chart.</div>
          )}
        </div>
      )}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
        <Field label="Cost basis / share" hint={sharesUp&&isNewBuy?"New average after this purchase":undefined}>
          <input value={costBasis} onChange={e=>setCostBasis(e.target.value)} type="number" step="any"
            style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
        </Field>
        <Field label="Current price" hint="Auto-refreshes">
          <input value={price} onChange={e=>setPrice(e.target.value)} type="number" step="any"
            style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
        </Field>
      </div>
      <Field label="Account" hint="Optional · imports replace holdings per account">
        <input value={account} onChange={e=>setAccount(e.target.value)} list="holding-accounts" placeholder="e.g. Fidelity Brokerage"
          style={inputStyle}/>
        <datalist id="holding-accounts">{accounts.map(a=><option key={a} value={a}/>)}</datalist>
      </Field>
      <Field label={holding?.adds?.length?"First purchase date":"Purchase date"} hint="Optional · used by the value chart; blank = estimated from cost basis">
        <input type="date" value={purchaseDate} max={today} onChange={e=>setPurchaseDate(e.target.value)}
          style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
      </Field>
      {err&&<div style={{fontSize:12,color:"var(--down)",marginBottom:12}}>{err}</div>}
      <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:4}}>
        <button onClick={onClose} className="btn" style={{padding:"8px 16px",fontSize:13}}>Cancel</button>
        <button onClick={submit} className="btn btn-primary" style={{padding:"8px 16px",fontSize:13}}>
          {holding?"Save changes":"Add holding"}
        </button>
      </div>
    </Modal>
  );
}
