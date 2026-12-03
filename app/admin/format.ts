export const money = (minor: number, currency = "LKR") => new Intl.NumberFormat("en-LK", { style: "currency", currency }).format(minor / 100);
export const colomboDateTime = (d: Date | string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short" }).format(new Date(d));
export const colomboDay = (d: Date | string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", day: "numeric", month: "short" }).format(new Date(d));
export const shortId = (id: string) => id.slice(-8).toUpperCase();
