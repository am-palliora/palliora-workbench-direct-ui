/** Ported verbatim from palliora-workbench-adapter's src/tools/registry.ts -- pure data, no server dependency at all. */
import { config } from "../config";

const ALL_TOOLS: Record<string, object> = {
  web_search: {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web and return the top 5 results (title + URL).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "The search query" },
        },
        required: ["query"],
      },
    },
  },
  web_fetch: {
    type: "function",
    function: {
      name: "web_fetch",
      description: "Fetch a webpage and return its text content.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The URL to fetch" },
        },
        required: ["url"],
      },
    },
  },
  calculator: {
    type: "function",
    function: {
      name: "calculator",
      description:
        "Evaluate an arithmetic expression (+ - * / ^ sqrt() and parentheses -- no modulo).",
      parameters: {
        type: "object",
        properties: {
          expression: {
            type: "string",
            description: 'e.g. "2 + 2 * 3" or "sqrt(2)"',
          },
        },
        required: ["expression"],
      },
    },
  },
  current_time: {
    type: "function",
    function: {
      name: "current_time",
      description:
        "Get the current date and time in a given IANA timezone (defaults to UTC).",
      parameters: {
        type: "object",
        properties: {
          timezone: {
            type: "string",
            description: 'IANA timezone name, e.g. "America/New_York"',
          },
        },
        required: [],
      },
    },
  },
  unit_convert: {
    type: "function",
    function: {
      name: "unit_convert",
      description:
        "Convert a numeric value between length, weight, or temperature units.",
      parameters: {
        type: "object",
        properties: {
          value: { type: "number" },
          from: { type: "string", description: 'e.g. "km", "lb", "celsius"' },
          to: {
            type: "string",
            description: 'e.g. "miles", "kg", "fahrenheit"',
          },
        },
        required: ["value", "from", "to"],
      },
    },
  },
  random: {
    type: "function",
    function: {
      name: "random",
      description:
        "Generate a random whole number in a range, or a random UUID.",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["number", "uuid"],
            description: 'Defaults to "number"',
          },
          min: {
            type: "number",
            description: "Defaults to 1 (ignored for type=uuid)",
          },
          max: {
            type: "number",
            description: "Defaults to 100 (ignored for type=uuid)",
          },
        },
        required: [],
      },
    },
  },
  wiki_summary: {
    type: "function",
    function: {
      name: "wiki_summary",
      description: "Get a short Wikipedia summary for an article title.",
      parameters: {
        type: "object",
        properties: { title: { type: "string" } },
        required: ["title"],
      },
    },
  },
  weather: {
    type: "function",
    function: {
      name: "weather",
      description:
        "Get the current weather for a location by name (city, place).",
      parameters: {
        type: "object",
        properties: { location: { type: "string" } },
        required: ["location"],
      },
    },
  },
  crypto_price: {
    type: "function",
    function: {
      name: "crypto_price",
      description: "Get the current price and 24h change for a cryptocurrency.",
      parameters: {
        type: "object",
        properties: {
          coin: {
            type: "string",
            description: 'e.g. "btc", "ethereum", or any CoinGecko coin id',
          },
          vsCurrency: {
            type: "string",
            description: 'Fiat currency code, defaults to "usd"',
          },
        },
        required: ["coin"],
      },
    },
  },
  currency_convert: {
    type: "function",
    function: {
      name: "currency_convert",
      description: "Convert an amount from one fiat currency to another.",
      parameters: {
        type: "object",
        properties: {
          amount: { type: "number" },
          from: {
            type: "string",
            description: '3-letter currency code, e.g. "USD"',
          },
          to: {
            type: "string",
            description: '3-letter currency code, e.g. "EUR"',
          },
        },
        required: ["amount", "from", "to"],
      },
    },
  },
  url_shorten: {
    type: "function",
    function: {
      name: "url_shorten",
      description: "Shorten a URL.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
    },
  },
};

/** Which tools are active is config-driven (config.toolsEnabled), not hardcoded. */
export function enabledToolSchemas(): object[] {
  return config.toolsEnabled.map((name) => ALL_TOOLS[name]).filter(Boolean);
}

/** name + description for each enabled tool -- for a /tools instant command. */
export function enabledToolSummaries(): {
  name: string;
  description: string;
}[] {
  return config.toolsEnabled
    .map((name) => ALL_TOOLS[name])
    .filter(Boolean)
    .map((schema: any) => ({
      name: schema.function.name,
      description: schema.function.description,
    }));
}
