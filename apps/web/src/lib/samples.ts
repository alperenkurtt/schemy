// Display details of the sample datasets: example questions, color, license credit.

export type Example = { lang: string; text: string };

/** Color of uploaded datasets (samples have their own tone). */
export const UPLOAD_TONE = "#7c5cff";

/** Credit line required by the data's license (e.g. CC BY 4.0). */
export type Source = { author: string; url?: string; license: string; licenseUrl: string; changes?: string };

export type SampleInfo = {
  examples: Example[];
  tone: string;
  source?: Source;
};

export const SAMPLE_INFO: Record<string, SampleInfo> = {
  northwind: {
    examples: [
      { lang: "EN", text: "What is this data about?" },
      { lang: "EN", text: "Which 5 products brought in the most revenue?" },
    ],
    tone: "#f47230",
  },
  outdoor: {
    examples: [
      { lang: "EN", text: "What is this data about?" },
      { lang: "EN", text: "How did monthly revenue change?" },
    ],
    tone: "#2f6bff",
    source: {
      author: "GenerateRealData",
      url: "https://www.kaggle.com/datasets/generaterealdata/synthetic-ecommerce-database",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      changes: "converted to Parquet",
    },
  },
};

export function uploadExamples(firstTable: string | undefined): Example[] {
  return [
    { lang: "EN", text: "What is this data about?" },
    ...(firstTable ? [{ lang: "EN", text: `Show 10 example rows from ${firstTable}` }] : []),
  ];
}
