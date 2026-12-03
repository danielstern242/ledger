import {
  Banknote, Car, CircleEllipsis, Clapperboard, Dumbbell, HeartPulse, House, Plane, Repeat, Scissors,
  ShieldCheck, ShoppingBag, ShoppingCart, TrendingUp, Undo2, Users, UtensilsCrossed, Wallet, Zap,
} from "lucide-react";

// One icon per spending category (Lucide, the open-source icon set the app already uses)
const ICONS = {
  Rent: House, Groceries: ShoppingCart, Dining: UtensilsCrossed, Transport: Car, Shopping: ShoppingBag,
  Subscriptions: Repeat, Entertainment: Clapperboard, Health: HeartPulse, Travel: Plane, Utilities: Zap,
  Insurance: ShieldCheck, Fitness: Dumbbell, "Personal Care": Scissors, "Cash/ATM": Banknote,
  "Peer Payments": Users, Investments: TrendingUp, Income: Wallet, Reimbursement: Undo2,
};

export function CategoryIcon({ category, size = 16, ...rest }) {
  const Icon = ICONS[category] || CircleEllipsis;
  return <Icon size={size} strokeWidth={2} aria-hidden="true" {...rest} />;
}
