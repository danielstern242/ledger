import { X, ArrowUpDown } from "lucide-react";

// ─── StatCard ─────────────────────────────────────────────────────────────────
export function StatCard({label,value,sub,onClick,clickable}) {
  return (
    <div className={`card${clickable?" card-hover":""}`}
      style={{borderRadius:8,padding:16,cursor:clickable?"pointer":undefined}}
      onClick={onClick}>
      <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:6}}>{label}</div>
      <div className="serif num" style={{fontSize:18,fontWeight:400,color:"var(--text-1)",lineHeight:1.2}}>{value}</div>
      <div style={{fontSize:11,color:"var(--text-4)",marginTop:4}}>{sub}</div>
    </div>
  );
}

// ─── DetailStat ───────────────────────────────────────────────────────────────
export function DetailStat({label,value,sub,valueClass=""}) {
  return (
    <div>
      <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:4}}>{label}</div>
      <div className={`mono ${valueClass}`} style={{fontSize:13,fontWeight:500,color:valueClass?"":  "var(--text-1)"}}>{value}</div>
      {sub&&<div className={`mono ${valueClass}`} style={{fontSize:11,marginTop:2,color:valueClass?"":"var(--text-3)"}}>{sub}</div>}
    </div>
  );
}

// ─── SortTh ───────────────────────────────────────────────────────────────────
export function SortTh({k,label,align,sortKey,sortDir,onClick}) {
  const active=sortKey===k;
  return (
    <th className="sort-th" onClick={()=>onClick(k)}
      style={{padding:"10px 8px",fontSize:11,textTransform:"uppercase",letterSpacing:"0.15em",
        color:active?"var(--accent)":"var(--text-4)",textAlign:align||"left",
        paddingLeft:align==="right"?undefined:16,fontWeight:active?600:500,whiteSpace:"nowrap"}}>
      <span style={{display:"inline-flex",alignItems:"center",gap:4}}>
        {label}<ArrowUpDown size={10} style={{opacity:active?1:0.35}}/>
      </span>
    </th>
  );
}

// ─── Modals ───────────────────────────────────────────────────────────────────
export function Modal({title,children,onClose,width=440}) {
  return (
    <div style={{position:"fixed",inset:0,zIndex:50,display:"flex",alignItems:"center",justifyContent:"center",padding:16,
      background:"rgba(0,0,0,0.55)",backdropFilter:"blur(6px)"}} onClick={onClose}>
      <div className="card" style={{borderRadius:12,width:"100%",maxWidth:width,boxShadow:"0 20px 60px rgba(0,0,0,0.4)"}} onClick={e=>e.stopPropagation()}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px",borderBottom:"1px solid var(--bd-card)"}}>
          <div className="serif" style={{fontSize:18,color:"var(--text-1)"}}>{title}</div>
          <button onClick={onClose} className="btn-ghost btn" style={{padding:6,borderRadius:6}}><X size={15}/></button>
        </div>
        <div style={{padding:20}}>{children}</div>
      </div>
    </div>
  );
}

export function Field({label,children,hint}) {
  return (
    <div style={{marginBottom:16}}>
      <label style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",display:"block",marginBottom:6}}>{label}</label>
      {children}
      {hint&&<div style={{fontSize:11,color:"var(--text-4)",marginTop:4}}>{hint}</div>}
    </div>
  );
}

export const inputStyle = {width:"100%",padding:"9px 12px",fontSize:13,borderRadius:8,display:"block"};
