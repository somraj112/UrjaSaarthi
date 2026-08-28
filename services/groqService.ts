import Groq from "groq-sdk";
import { UserInput, SolarAnalysis } from "../types";

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
  dangerouslyAllowBrowser: true,
});

const MODEL = "openai/gpt-oss-120b";
const MAX_RETRIES = 2;

const delay = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableError = (err: any): boolean => {
  const status = err?.status;

  // Retry only transient/server/rate-limit failures
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    !status
  );
};

export const getSolarAnalysis = async (
  input: UserInput,
  retryCount = 0
): Promise<SolarAnalysis> => {
  const applianceList = Object.entries(input.appliances)
    .filter(([_, count]) => count > 0)
    .map(([id, count]) => `${id}: ${count}`)
    .join(", ");

  const systemPrompt = `
You are an expert Solar Energy Consultant in India.

Return ONLY a valid JSON object.
Never return markdown.
Never return placeholder values.
Do not return zero or negative values for financial or solar recommendation metrics.
`;

  const technicalAnalysisPrompt = `
Perform a professional solar energy audit for a household in ${input.location}.

MONTHLY BILL: ₹${input.monthlyBill}
APPLIANCES: ${applianceList || "Standard household lighting"}
HOUSE TYPE: ${input.houseType}

Rules:
- recommendedCapacityKw must be greater than 0.
- investmentCost must be greater than 0.
- monthlySavings must be greater than 0.
- paybackYears must be between 3 and 6.
- graphData must contain exactly 10 points.
- Return 4 provider entries when reliable information is available.
- Do not invent certifications.
- Do not invent subsidy links.

Return JSON with this structure:

{
  "recommendedCapacityKw": number,
  "estimatedPanels": number,
  "monthlySavings": number,
  "paybackYears": number,
  "co2Reduction": number,
  "investmentCost": number,
  "potentialScore": number,
  "detailedAnalysis": "string",
  "graphData": [
    {
      "year": number,
      "cumulativeSavings": number,
      "initialCost": number
    }
  ],
  "subsidies": [
    {
      "name": "string",
      "details": "string",
      "eligibility": "string",
      "applicationProcess": "string",
      "link": "string"
    }
  ],
  "localProviders": [
    {
      "name": "string",
      "description": "string",
      "url": "string"
    }
  ]
}
`;

  try {
    const chatCompletion = await groq.chat.completions.create({
      model: MODEL,
      temperature: 0.2,

      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: technicalAnalysisPrompt,
        },
      ],

      response_format: {
        type: "json_object",
      },
    });

    const responseContent =
      chatCompletion.choices[0]?.message?.content;

    if (!responseContent) {
      throw new Error("Groq returned an empty response.");
    }

    const data = JSON.parse(responseContent);

    // Basic validation
    if (
      typeof data.recommendedCapacityKw !== "number" ||
      data.recommendedCapacityKw <= 0
    ) {
      throw new Error("Invalid recommended solar capacity.");
    }

    if (
      typeof data.investmentCost !== "number" ||
      data.investmentCost <= 0
    ) {
      throw new Error("Invalid investment cost.");
    }

    if (
      typeof data.monthlySavings !== "number" ||
      data.monthlySavings <= 0
    ) {
      throw new Error("Invalid monthly savings.");
    }

    if (
      !Array.isArray(data.graphData) ||
      data.graphData.length !== 10
    ) {
      throw new Error("Invalid graph data.");
    }

    if (
      !Array.isArray(data.subsidies)
    ) {
      data.subsidies = [];
    }

    if (
      !Array.isArray(data.localProviders) ||
      data.localProviders.length === 0
    ) {
      data.localProviders = [];
    }

    return {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      input,
      ...data,
    };
  } catch (err: any) {
    console.error("Groq analysis error:", err);

    if (retryCount < MAX_RETRIES && isRetryableError(err)) {
      const waitTime = 2000 * Math.pow(2, retryCount);

      console.warn(
        `Retry attempt ${retryCount + 1}/${MAX_RETRIES} after ${waitTime}ms`
      );

      await delay(waitTime);

      return getSolarAnalysis(input, retryCount + 1);
    }

    throw err;
  }
};