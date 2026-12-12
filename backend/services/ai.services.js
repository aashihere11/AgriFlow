const { Type } = require("@google/genai");
const { ai } = require("../config/client");

async function generateDescription(productName, category) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    config: {
      systemInstruction:
        "You write clear, helpful, and concise product descriptions in 2-3 sentences.",
    },
    contents: `Generate a description for product: "${productName}" in category: "${category}".`,
  });

  return response.text;
}

async function analyzeProductImage(imageBuffer, mimeType, unit = "kg") {
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      {
        inlineData: {
          data: imageBuffer.toString("base64"),
          mimeType,
        },
      },
      `Analyze this farm product image for an Indian marketplace. Identify product name, category, freshness grade, 2-sentence description, and realistic price per ${unit} in INR as per todays market price.`,
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          category: {
            type: Type.STRING,
            enum: ["vegetables", "fruits", "grains", "dairy", "spices"],
          },
          freshnessGrade: {
            type: Type.STRING,
            enum: ["Grade A (Farm Fresh)", "Grade B (Standard)", "Needs Quick Sale"],
          },
          suggestedPrice: { type: Type.NUMBER },
          priceRange: { type: Type.STRING },
          priceReason: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: [
          "name",
          "category",
          "freshnessGrade",
          "suggestedPrice",
          "priceRange",
          "priceReason",
          "description",
        ],
      },
    },
  });

  return JSON.parse(response.text);
}


module.exports = { generateDescription, analyzeProductImage };