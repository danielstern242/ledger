import { useState } from "react";
import { Field, Modal, inputStyle } from "./ui.jsx";
import { fmtNum } from "../lib/format.js";

export function HoldingModal({holding,holdings=[],accounts=[],defaultAccount="",onClose,onSave}) {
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

  // Adding a stock you already hold: record it as a new purchase of that holding instead
  // of a second row. Matches the account you picked, or the only holding of that ticker.
  const t=ticker.trim().toUpperCase();
  const same=holding?[]:holdings.filter(h=>h.ticker===t);
  const acct=account.trim();
  const existing=same.find(h=>(h.account||"")===acct)||(!acct&&same.length===1?same[0]:null);
  const synced=existing?.dates?.source==="plaid";
  const [buyShares,setBuyShares]=useState("");
  const [buyPrice,setBuyPrice]=useState("");
  const bs=parseFloat(buyShares), bp=parseFloat(buyPrice);
  const after=existing&&bs>0&&bp>=0?{shares:existing.shares+bs,avg:(existing.shares*existing.costBasis+bs*bp)/(existing.shares+bs)}:null;

  const addPurchase=()=>{
    if(!(bs>0)) return setErr("Enter the number of shares bought");
    if(!(bp>=0)||buyPrice==="") return setErr("Enter the price paid per share");
    onSave({addPurchase:{id:existing.id,shares:bs,cost:bp,date:buyDate||today}});
  };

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
      {!holding&&same.length>1&&!existing&&(
        <Field label="Account" hint={`You hold ${t} in more than one account`}>
          <select value={acct} onChange={e=>setAccount(e.target.value)} style={inputStyle}>
            <option value="">Choose the account…</option>
            {same.map(h=><option key={h.id} value={h.account||""}>{h.account||"No account"}</option>)}
          </select>
        </Field>
      )}
      {existing?(
        <>
          <div style={{margin:"-4px 0 14px",padding:"10px 12px",borderRadius:8,background:"var(--accent-dim)",border:"1px solid var(--accent-bd)",fontSize:12.5,color:"var(--text-2)"}}>
            You already hold <b>{fmtNum(existing.shares,4).replace(/\.?0+$/,"")} {t}</b>{existing.account?<> in {existing.account}</>:null} at an average of ${fmtNum(existing.costBasis,2)}.
            {synced?<> It syncs from your brokerage, so new purchases show up there on the next sync.</>:<> This adds a new purchase to it.</>}
          </div>
          {!synced&&<>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <Field label="Shares bought">
                <input value={buyShares} onChange={e=>setBuyShares(e.target.value)} type="number" step="any" autoFocus style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
              </Field>
              <Field label="Price paid / share">
                <input value={buyPrice} onChange={e=>setBuyPrice(e.target.value)} type="number" step="any" style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
              </Field>
            </div>
            <Field label="Purchase date">
              <input type="date" value={buyDate} max={today} onChange={e=>setBuyDate(e.target.value)} style={{...inputStyle,fontFamily:"JetBrains Mono"}}/>
            </Field>
            {after&&<div style={{fontSize:12.5,color:"var(--text-3)",margin:"-4px 0 12px"}}>
              After this: {fmtNum(after.shares,4).replace(/\.?0+$/,"")} shares at an average of ${fmtNum(after.avg,2)}.
            </div>}
          </>}
          {err&&<div style={{fontSize:12,color:"var(--down)",marginBottom:12}}>{err}</div>}
          <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:4}}>
            <button onClick={onClose} className="btn" style={{padding:"8px 16px",fontSize:13}}>Cancel</button>
            {!synced&&<button onClick={addPurchase} className="btn btn-primary" style={{padding:"8px 16px",fontSize:13}}>Add purchase</button>}
          </div>
        </>
      ):<>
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
      </>}
    </Modal>
  );
}
