// Bugün sayfasının /api/kaptan/status?full=1 yanıtı (sipariş tutarı / satıcı bilgisi içermez).
export interface TodayCapacity {
  role: "stock" | "product" | "asin";
  market: "US" | "UK";
  active: number;
  total: number;
  target: number;
  enough: boolean;
  measured: boolean;
  slow: boolean;
  backlog: number;
  backlogDays: number | null;
  throttled: number;
}

export interface TodaySales {
  todayCalls: number;
  dailyCallTarget: number;
  poolNew: number;
  myOpen: number;
  weekSales: number;
  weekSalesTarget: number;
  nextAppointmentAt: string | null;
}

export interface TodayTask {
  id: string;
  title: string;
  priority: "normal" | "urgent";
  daysOpen: number;
}

export interface TodayStatus {
  role: "admin" | "operator";
  firstName: string;
  telegramConnected: boolean;
  counts: { attention: number };
  tasks: { open: number; urgent: number };
  capacities: TodayCapacity[] | null;
  /** Doğrulamada takılan / iş bitirmeyen eklentiler (kırmızı şerit). */
  stuckAgents?: { id: string; name: string; alert: "captcha" | "stuck" }[];
  sales: TodaySales | null;
  openTasks: TodayTask[] | null;
}
