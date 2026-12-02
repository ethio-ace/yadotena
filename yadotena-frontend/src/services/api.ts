import { MenuItem, Order, Table, User, ServiceRequest, Expense, MenuCategory, DiningSession, AddonItem, Product, ProductSale, ProductPurchase, ProductAnalytics, RestaurantSettings, MenuIngredient, DayCloseReport, OrderBoard } from "../types";

import { API_BASE, SESSION_ENDED_EVENT, authHeaders } from "@/lib/config";

export const API_BASE_URL = API_BASE;

// Strict requests for order-critical flows — never silently fall back to mocks
async function requestApiStrict<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  // Writes get longer: aborting a slow POST loses the response even when the
  // server created the order (retries are safe — they reuse the idempotency key).
  const method = (options.method || "GET").toUpperCase();
  const timeoutMs = method === "GET" ? 20000 : 45000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(options.headers || {});

  const sentAuth = !headers.has("Authorization") && Object.keys(authHeaders()).length > 0;
  if (sentAuth) {
    headers.set("Authorization", authHeaders().Authorization);
  }
  
  // If the body is FormData, do NOT set Content-Type to application/json
  // Let the browser automatically set the Content-Type with the correct boundary
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  // Ensure endpoint starts with / and has NO trailing slash for clean REST requests
  let cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  if (cleanEndpoint.length > 1 && cleanEndpoint.endsWith("/")) {
    cleanEndpoint = cleanEndpoint.replace(/\/+$/, "");
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${cleanEndpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) {
      throw new Error("The server is taking too long to answer. Please try again.");
    }
    throw new Error("Can't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timeoutId);
  }

  // The API rejected our staff token (expired, revoked, deactivated): end the session.
  if (res.status === 401 && sentAuth && typeof window !== "undefined") {
    window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let body: unknown;
    try {
      const errorBody = await res.json();
      body = errorBody;
      if (errorBody.detail) message = errorBody.detail;
      else if (errorBody.error) {
        message = typeof errorBody.error === "string" ? errorBody.error : JSON.stringify(errorBody.error);
      }
      else if (errorBody.unavailable_items) {
        message = `Unavailable: ${errorBody.unavailable_items.join(", ")}`;
      }
      else if (errorBody && typeof errorBody === "object") {
        // DRF field errors: {"reason": ["Give a short reason…"]} — show the first one.
        const first = Object.values(errorBody)[0];
        const text = Array.isArray(first) ? first[0] : first;
        if (typeof text === "string" && text) message = text;
      }
    } catch {
      // ignore parse errors
    }
    // Keep the parsed body (e.g. DRF field errors) for forms that highlight fields.
    throw Object.assign(new Error(message), { status: res.status, body });
  }

  if (res.status === 204) {
    return {} as T;
  }

  return (await res.json()) as T;
}

function serializeOrderItems(items: Array<{
  menuItemId: string;
  quantity: number;
  specialInstructions?: string;
  selectedAddons?: string[];
}>) {
  return items.map((it) => ({
    menuItemId: it.menuItemId,
    quantity: it.quantity,
    specialInstructions: it.specialInstructions || "",
    selectedAddons: it.selectedAddons || [],
  }));
}

export const api = {
  categories: {
    getAll: async (): Promise<MenuCategory[]> => {
      return requestApiStrict<MenuCategory[]>("/categories", { method: "GET" });
    },
    create: async (category: Omit<MenuCategory, "id">): Promise<MenuCategory> => {
      return requestApiStrict<MenuCategory>("/categories", {
        method: "POST",
        body: JSON.stringify(category),
      });
    },
    update: async (id: string, updates: Partial<MenuCategory>): Promise<MenuCategory> => {
      return requestApiStrict<MenuCategory>(`/categories/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    delete: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/categories/${id}`, { method: "DELETE" });
    },
  },

  menu: {
    getAll: async (): Promise<MenuItem[]> => {
      return requestApiStrict<MenuItem[]>("/menu", { method: "GET" });
    },
    /** Best-selling items ranked by ordered quantity (public, no auth). */
    getPopular: async (limit?: number): Promise<(MenuItem & { orderCount?: number })[]> => {
      const q = limit ? `?limit=${limit}` : "";
      return requestApiStrict<(MenuItem & { orderCount?: number })[]>(`/menu/popular${q}`, { method: "GET" });
    },
    getById: async (id: string): Promise<MenuItem | undefined> => {
      return requestApiStrict<MenuItem>(`/menu/${id}`, { method: "GET" });
    },
    create: async (item: FormData | any): Promise<MenuItem> => {
      // Allow passing FormData directly for file uploads
      if (item instanceof FormData) {
        return requestApiStrict<MenuItem>("/menu", {
          method: "POST",
          body: item,
        });
      }
      return requestApiStrict<MenuItem>("/menu", {
        method: "POST",
        body: JSON.stringify({
          ...item,
          category: item.category,
          preparation_time: item.preparationTime,
          dietary_tags: item.dietaryTags,
        }),
      });
    },
    update: async (id: string, updates: FormData | any): Promise<MenuItem> => {
      // Allow passing FormData directly for file uploads
      if (updates instanceof FormData) {
        return requestApiStrict<MenuItem>(`/menu/${id}`, {
          method: "PATCH",
          body: updates,
        });
      }
      return requestApiStrict<MenuItem>(`/menu/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...updates,
          category: updates.category,
          preparation_time: updates.preparationTime,
          dietary_tags: updates.dietaryTags,
        }),
      });
    },
    toggleAvailability: async (id: string): Promise<MenuItem> => {
      return requestApiStrict<MenuItem>(`/menu/${id}/toggle-availability`, { method: "POST" });
    },
    delete: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/menu/${id}`, { method: "DELETE" });
    },
  },

  addons: {
    getAll: async (params?: { category_id?: string; menu_item_id?: string; scope?: string }): Promise<AddonItem[]> => {
      const cleanParams: Record<string, string> = {};
      if (params?.category_id) cleanParams.category_id = params.category_id;
      if (params?.menu_item_id) cleanParams.menu_item_id = params.menu_item_id;
      if (params?.scope) cleanParams.scope = params.scope;
      const query = new URLSearchParams(cleanParams).toString();
      const endpoint = query ? `/addons?${query}` : "/addons";
      return requestApiStrict<AddonItem[]>(endpoint, { method: "GET" });
    },
    getRespectiveForMenuItem: async (menuItemId: string): Promise<AddonItem[]> => {
      return requestApiStrict<AddonItem[]>(`/menu/${menuItemId}/addons`, { method: "GET" });
    },
    create: async (data: Partial<AddonItem>): Promise<AddonItem> => {
      return requestApiStrict<AddonItem>("/addons", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    update: async (id: string, updates: Partial<AddonItem>): Promise<AddonItem> => {
      return requestApiStrict<AddonItem>(`/addons/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    delete: async (id: string): Promise<void> => {
      await requestApiStrict<void>(`/addons/${id}`, { method: "DELETE" });
    },
  },

  tables: {
    getAll: async (): Promise<Table[]> => {
      return requestApiStrict<Table[]>("/tables", { method: "GET" });
    },
    getById: async (id: string): Promise<Table | undefined> => {
      return requestApiStrict<Table>(`/tables/${id}`, { method: "GET" });
    },
    create: async (tableData: { name: string; capacity: number; id?: string; status?: Table["status"] }): Promise<Table> => {
      return requestApiStrict<Table>("/tables", {
        method: "POST",
        body: JSON.stringify(tableData),
      });
    },
    update: async (id: string, updates: Partial<Table>): Promise<Table> => {
      return requestApiStrict<Table>(`/tables/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    updateStatus: async (id: string, status: Table["status"]): Promise<Table> => {
      return requestApiStrict<Table>(`/tables/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
    delete: async (id: string): Promise<void> => {
      await requestApiStrict<void>(`/tables/${id}`, { method: "DELETE" });
    },
    startSession: async (tableId: string): Promise<DiningSession> => {
      return requestApiStrict<DiningSession>(`/tables/${tableId}/start-session`, {
        method: "POST",
      });
    },
  },

  sessions: {
    getActiveForTable: async (tableId: string): Promise<DiningSession> => {
      return requestApiStrict<DiningSession>(`/sessions/active?table=${encodeURIComponent(tableId)}`, {
        method: "GET",
      });
    },
  },

  orders: {
    getAll: async (): Promise<Order[]> => {
      return requestApiStrict<Order[]>("/orders", { method: "GET" });
    },
    /** Orders created at/after an ISO-8601 instant (e.g. local midnight for "today"). */
    getAllSince: async (since: string): Promise<Order[]> => {
      return requestApiStrict<Order[]>(
        `/orders?since=${encodeURIComponent(since)}`,
        { method: "GET" }
      );
    },
    getById: async (id: string): Promise<Order | undefined> => {
      return requestApiStrict<Order>(`/orders/${id}`, { method: "GET" });
    },
    /** Public order-progress board for the café TV (codes, tables, stages — nothing private). */
    board: async (): Promise<OrderBoard> => {
      return requestApiStrict<OrderBoard>("/orders/board", { method: "GET" });
    },
    /** Public order tracking by full order id or 6-character ticket number. */
    lookup: async (number: string): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/lookup?number=${encodeURIComponent(number)}`, { method: "GET" });
    },
    create: async (
      order: Omit<Order, "id" | "createdAt" | "updatedAt" | "total" | "items" | "status"> & {
        status?: Order["status"];
        items: Array<{
          menuItemId: string;
          quantity: number;
          specialInstructions?: string;
          selectedAddons?: string[];
        }>;
        idempotencyKey?: string;
        /** Guest orders: the table's secret QR key (required when the owner enables it). */
        tableKey?: string;
        /** Website delivery: the transfer screenshot, the account code paid to, optional reference. */
        paymentProof?: File;
        paymentMethod?: string;
        paymentReference?: string;
        /** "WEBSITE" = placed from the customer site: always a guest order (waits for approval). */
        source?: "WEBSITE";
      }
    ): Promise<Order> => {
      const idempotencyKey = order.idempotencyKey || `idem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const payload = {
          type: order.type,
          paymentStatus: order.paymentStatus || "PENDING",
          tableId: order.tableId,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          deliveryAddress: order.deliveryAddress,
          paymentPreference: order.paymentPreference || undefined,
          notes: order.notes || undefined,
          idempotencyKey: idempotencyKey,
          tableKey: order.tableKey || undefined,
          paymentMethod: order.paymentMethod || undefined,
          paymentReference: order.paymentReference || undefined,
          source: order.source || undefined,
          items: serializeOrderItems(order.items),
      };
      let body: BodyInit = JSON.stringify(payload);
      if (order.paymentProof) {
        // Multipart: the order as JSON plus the screenshot file.
        const form = new FormData();
        form.append("order", JSON.stringify(payload));
        form.append("paymentProof", order.paymentProof);
        body = form;
      }
      return requestApiStrict<Order>("/orders", {
        method: "POST",
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
        body,
      });
    },
    updateStatus: async (id: string, status: Order["status"]): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
    addItems: async (
      id: string,
      newItems: Array<{
        menuItemId: string;
        quantity: number;
        specialInstructions?: string;
        selectedAddons?: string[];
      }>
    ): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/add-items`, {
        method: "POST",
        body: JSON.stringify({ items: serializeOrderItems(newItems) }),
      });
    },
    /**
     * Advance a kitchen *round* through its lifecycle without touching other
     * rounds of the same order. `roundNumber` targets one round; omit it (or
     * pass itemIds) to act on all eligible items (e.g. waiter "serve ready").
     */
    kitchenAction: async (
      id: string,
      body: {
        roundNumber?: number;
        itemIds?: string[];
        /** approve/reject review a guest's DRAFT round (waiter). void = manager takes cooked/served lines off the bill. */
        action: "start" | "ready" | "serve" | "cancel" | "approve" | "reject" | "void";
        /** Required for void; recorded for cancel. */
        reason?: string;
      }
    ): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/kitchen`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    /** Cancel the whole ticket. Floor staff: only untouched, unpaid tickets. */
    cancel: async (id: string, reason: string): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    /** Manager-only: take cooked/served lines off the bill (refunds any overpayment). */
    voidItems: async (id: string, itemIds: string[], reason: string): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/kitchen`, {
        method: "POST",
        body: JSON.stringify({ action: "void", itemIds, reason }),
      });
    },
    /** Manager-only refund, recorded as its own payment row. */
    refund: async (id: string, amount: number, reason: string): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/refund`, {
        method: "POST",
        body: JSON.stringify({ amount, reason }),
      });
    },
    /** Move a dine-in ticket; returns the ticket that now holds the food (merged if the table was busy). */
    move: async (id: string, tableId: string): Promise<Order> => {
      return requestApiStrict<Order>(`/orders/${id}/move`, {
        method: "POST",
        body: JSON.stringify({ tableId }),
      });
    },
  },

  serviceRequests: {
    getAll: async (): Promise<ServiceRequest[]> => {
      return requestApiStrict<ServiceRequest[]>("/service-requests", { method: "GET" });
    },
    create: async (req: {
      tableId: string;
      type: "WAITER" | "BILL" | "ASSISTANCE";
      notes?: string;
    }): Promise<ServiceRequest> => {
      return requestApiStrict<ServiceRequest>("/service-requests", {
        method: "POST",
        body: JSON.stringify({
          tableId: req.tableId,
          type: req.type,
          notes: req.notes,
        }),
      });
    },
    resolve: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/service-requests/${id}/resolve`, { method: "POST" });
    },
  },

  expenses: {
    getAll: async () => {
      return requestApiStrict<Expense[]>("/expenses", { method: "GET" });
    },
    create: async (data: any) => {
      return requestApiStrict<Expense>("/expenses", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
  },

  customers: {
    getAll: async () => {
      return requestApiStrict<any[]>("/customers", { method: "GET" });
    },
    create: async (data: any) => {
      return requestApiStrict<any>("/customers", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
  },

  payments: {
    getAll: async () => {
      return requestApiStrict<any[]>("/payments", { method: "GET" });
    },
    create: async (data: {
      orderId: string;
      amount: number;
      method: string;
      transactionRef?: string;
      receiptUrl?: string;
      reference?: string;
      notes?: string;
    }) => {
      return requestApiStrict<any>("/payments", {
        method: "POST",
        body: JSON.stringify({
          orderId: data.orderId,
          amount: data.amount,
          method: data.method,
          transactionRef: data.transactionRef || data.reference,
          receiptUrl: data.receiptUrl,
          reference: data.reference || data.transactionRef,
          notes: data.notes,
        }),
      });
    },
  },

  paymentMethods: {
    getAll: async (showAll?: boolean): Promise<any[]> => {
      const query = showAll ? "?all=true" : "";
      return requestApiStrict<any[]>(`/payment-methods${query}`, { method: "GET" });
    },
    getById: async (id: string): Promise<any> => {
      return requestApiStrict<any>(`/payment-methods/${id}`, { method: "GET" });
    },
    create: async (data: any): Promise<any> => {
      return requestApiStrict<any>("/payment-methods", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    update: async (id: string, updates: any): Promise<any> => {
      return requestApiStrict<any>(`/payment-methods/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    delete: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/payment-methods/${id}`, { method: "DELETE" });
    },
  },

  activityLogs: {
    getAll: async (params?: { role?: string; entityType?: string; action?: string; search?: string; startDate?: string; endDate?: string; limit?: number }): Promise<any[]> => {
      const queryParts: string[] = [];
      if (params?.role) queryParts.push(`role=${encodeURIComponent(params.role)}`);
      if (params?.entityType) queryParts.push(`entityType=${encodeURIComponent(params.entityType)}`);
      if (params?.action) queryParts.push(`action=${encodeURIComponent(params.action)}`);
      if (params?.search) queryParts.push(`search=${encodeURIComponent(params.search)}`);
      if (params?.startDate) queryParts.push(`startDate=${encodeURIComponent(params.startDate)}`);
      if (params?.endDate) queryParts.push(`endDate=${encodeURIComponent(params.endDate)}`);
      if (params?.limit) queryParts.push(`limit=${params.limit}`);
      const queryString = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
      return requestApiStrict<any[]>(`/activity-logs${queryString}`, { method: "GET" });
    },
    getById: async (id: string): Promise<any> => {
      return requestApiStrict<any>(`/activity-logs/${id}`, { method: "GET" });
    },
  },

  settings: {
    get: async (): Promise<RestaurantSettings> => {
      return requestApiStrict<RestaurantSettings>("/settings", { method: "GET" });
    },
    update: async (data: Partial<RestaurantSettings>): Promise<RestaurantSettings> => {
      return requestApiStrict<RestaurantSettings>("/settings", {
        method: "PUT",
        body: JSON.stringify(data),
      });
    },
  },

  media: {
    upload: async (file: File): Promise<{ url: string; publicUrl: string }> => {
      try {
        // 1. Request presigned PUT URL from backend for direct S3 upload
        const presign = await requestApiStrict<{
          uploadUrl: string;
          key: string;
          publicUrl: string;
        }>("/media/presign", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type || "image/jpeg",
          }),
        });

        if (presign && presign.publicUrl) {
          // Fire-and-forget background upload & confirmation to S3 storage
          if (presign.uploadUrl) {
            (async () => {
              try {
                const s3Put = await fetch(presign.uploadUrl, {
                  method: "PUT",
                  headers: {
                    "Content-Type": file.type || "image/jpeg",
                  },
                  body: file,
                });

                if (s3Put.ok) {
                  await requestApiStrict<{ url: string; publicUrl: string }>(
                    "/media/confirm-presigned",
                    {
                      method: "POST",
                      body: JSON.stringify({
                        key: presign.key,
                        filename: file.name,
                      }),
                    }
                  );
                }
              } catch (bgErr) {
                console.warn("Background S3 upload transfer error:", bgErr);
              }
            })();
          }

          // Return public URL IMMEDIATELY (~20ms response) so DB insert and UI submit proceed without blocking!
          const finalURL = presign.publicUrl;
          return { url: finalURL, publicUrl: finalURL };
        }
      } catch (err) {
        console.warn("Presigned upload attempt bypassed, falling back to direct server upload:", err);
      }

      // 2. Direct server upload fallback if presign fails
      const formData = new FormData();
      formData.append("file", file);
      return requestApiStrict<{ url: string; publicUrl: string }>("/media/upload", {
        method: "POST",
        body: formData,
      });
    },
  },

  users: {
    getAll: async (): Promise<User[]> => {
      return requestApiStrict<User[]>("/users", { method: "GET" });
    },
    create: async (userData: Partial<User> & { password?: string }): Promise<User> => {
      return requestApiStrict<User>("/users", {
        method: "POST",
        body: JSON.stringify(userData),
      });
    },
    update: async (id: string, updates: Partial<User> & { password?: string }): Promise<User> => {
      return requestApiStrict<User>(`/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    toggleStatus: async (id: string): Promise<User> => {
      return requestApiStrict<User>(`/users/${id}/toggle-status`, { method: "POST" });
    },
    delete: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/users/${id}`, { method: "DELETE" });
    },
  },

  employees: {
    getAll: async () => {
      return requestApiStrict<any[]>("/users", { method: "GET" });
    },
  },

  reports: {
    getSummary: async () => {
      return requestApiStrict<any>("/reports/summary", { method: "GET" });
    },
    /** End-of-day report for a cafe day (YYYY-MM-DD, default today). */
    getDayClose: async (date?: string): Promise<DayCloseReport> => {
      const q = date ? `?date=${encodeURIComponent(date)}` : "";
      return requestApiStrict<DayCloseReport>(`/reports/day-close${q}`, { method: "GET" });
    },
    closeDay: async (data: { date: string; countedCash: number; notes?: string }): Promise<DayCloseReport> => {
      return requestApiStrict<DayCloseReport>("/reports/day-close", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
  },

  menuIngredients: {
    getForItem: async (menuItemId: string): Promise<MenuIngredient[]> => {
      return requestApiStrict<MenuIngredient[]>(`/menu-ingredients?menuItem=${encodeURIComponent(menuItemId)}`, { method: "GET" });
    },
    create: async (data: { menuItemId: string; productId: string; quantity: number }): Promise<MenuIngredient> => {
      return requestApiStrict<MenuIngredient>("/menu-ingredients", { method: "POST", body: JSON.stringify(data) });
    },
    update: async (id: number, data: { quantity: number }): Promise<MenuIngredient> => {
      return requestApiStrict<MenuIngredient>(`/menu-ingredients/${id}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    delete: async (id: number): Promise<void> => {
      return requestApiStrict<void>(`/menu-ingredients/${id}`, { method: "DELETE" });
    },
  },

  analytics: {
    getSummary: async (params?: { range?: string; from?: string; to?: string }) => {
      const q = params?.range ? `?from=${params.from || ""}&to=${params.to || ""}` : "";
      return requestApiStrict<any>(`/staff/analytics${q}`, { method: "GET" });
    },
  },

  products: {
    getAll: async (): Promise<Product[]> => {
      return requestApiStrict<Product[]>("/products/", { method: "GET" });
    },
    getAnalytics: async (): Promise<ProductAnalytics> => {
      return requestApiStrict<ProductAnalytics>("/products/analytics/", { method: "GET" });
    },
    create: async (product: Omit<Product, "id" | "created_at" | "updated_at">): Promise<Product> => {
      return requestApiStrict<Product>("/products/", {
        method: "POST",
        body: JSON.stringify(product),
      });
    },
    update: async (id: string, updates: Partial<Product>): Promise<Product> => {
      return requestApiStrict<Product>(`/products/${id}/`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    delete: async (id: string): Promise<void> => {
      return requestApiStrict<void>(`/products/${id}/`, { method: "DELETE" });
    },
  },
  
  productSales: {
    getAll: async (): Promise<ProductSale[]> => {
      return requestApiStrict<ProductSale[]>("/product-sales/", { method: "GET" });
    },
    create: async (sale: { product: string; quantity: number }): Promise<ProductSale> => {
      return requestApiStrict<ProductSale>("/product-sales/", {
        method: "POST",
        body: JSON.stringify(sale),
      });
    },
  },
  
  productPurchases: {
    getAll: async (): Promise<ProductPurchase[]> => {
      return requestApiStrict<ProductPurchase[]>("/product-purchases/", { method: "GET" });
    },
    create: async (purchase: { product: string; quantity: number; total_cost: number }): Promise<ProductPurchase> => {
      return requestApiStrict<ProductPurchase>("/product-purchases/", {
        method: "POST",
        body: JSON.stringify(purchase),
      });
    },
  },
};
