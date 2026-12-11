import { describe, expect, it } from "vitest";
import {
  embedTexts,
  generateGroundedAnswer,
  isGeminiConfigured,
  NOT_FOUND_ANSWER,
  rerankPassages,
} from "../api/_lib/gemini";
import { processUserQuery, type ConversationTurn } from "../src/utils/queryProcessor";
import { lexicalSimilarity, rankChunksByVector, splitTextIntoChunks } from "../src/utils/ragMath";
import type { DocumentChunk } from "../src/types/nexus";

// Realistic multi-section documents for comprehensive 12-case RAG quality evaluation
const DOC_DBMS = [
  "# Database Normalization Guide\n\nNormalization is the systematic process of organizing relational database schemas to minimize data redundancy and eliminate update, insertion, and deletion anomalies.\n\n## First Normal Form (1NF) and Second Normal Form (2NF)\nA relation is in 1NF if every attribute contains only atomic (indivisible) values and there are no repeating groups. A relation is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on the entire primary key, eliminating partial dependencies on composite keys.",
  "## Third Normal Form (3NF)\nA relation is in 3NF if it is in 2NF and has no transitive dependencies, meaning no non-prime attribute depends on another non-prime attribute. Formally, for every non-trivial functional dependency X -> A, either X is a superkey or A is a prime attribute.\n\n## Boyce-Codd Normal Form (BCNF)\nBCNF is a strictly stronger version of 3NF. A relation is in BCNF if and only if for every non-trivial functional dependency X -> Y, X is a superkey. Decomposing a schema into BCNF eliminates all redundancy caused by functional dependencies, though BCNF decomposition may not always preserve every functional dependency, whereas 3NF decomposition always guarantees lossless-join and dependency preservation.",
  "## Normalization Steps and Trade-offs\nTo normalize a schema step by step:\n1. Identify all candidate keys and functional dependencies.\n2. Remove repeating groups to satisfy 1NF.\n3. Split partial dependencies on composite keys to satisfy 2NF.\n4. Separate transitive dependencies to satisfy 3NF.\n5. Decompose any remaining determinant that is not a superkey to achieve BCNF.\n\nAdvantages: Eliminates update, insertion, and deletion anomalies while saving storage. Limitations: Excessive joins across many normalized tables can increase read query latency in analytical workloads.",
].join("\f");

const DOC_ML = [
  "# Unsupervised Clustering Algorithms\n\n## K-Means Clustering\nK-Means partitions n data points into k spherical clusters by minimizing the within-cluster sum of squares (WCSS). Objective formula:\n`J = sum_{i=1..k} sum_{x in C_i} ||x - mu_i||^2`\nwhere `mu_i` is the centroid of cluster `C_i`.\n\nSteps of K-Means:\n1. Choose k initial centroids.\n2. Assign every point to its nearest centroid using Euclidean distance.\n3. Recompute each centroid as the mean of assigned points.\n4. Repeat assignment and update until centroids converge.\n\nTime complexity is `O(n * k * d * t)` where `t` is the number of iterations and `d` is dimensionality. Advantages: Fast and scales well to large datasets. Limitations: Requires specifying k in advance, sensitive to outliers, and assumes convex spherical clusters.",
  "## DBSCAN (Density-Based Spatial Clustering of Applications with Noise)\nDBSCAN discovers clusters of arbitrary shape by grouping densely packed points using two hyperparameters: neighborhood radius `eps` and minimum points `minPts`. A point with at least `minPts` neighbors within `eps` is a core point; points reachable from a core point belong to the cluster, and sparse isolated points are labeled as noise/outliers.\n\nTime complexity is `O(n log n)` with spatial indexing (`O(n^2)` without an index). Advantages: Does not require choosing k beforehand, detects arbitrary non-spherical cluster shapes, and naturally isolates noise/outliers. Limitations: Struggles with clusters of varying density and sensitive to the choice of `eps`.",
].join("\f");

const DOC_OS = [
  "# Operating Systems Deadlock Avoidance\n\n## Banker's Algorithm\nBanker's Algorithm prevents deadlock dynamically by simulating resource allocation before granting a request. It maintains four structures: `Available`, `Max`, `Allocation`, and `Need`, where `Need[i][j] = Max[i][j] - Allocation[i][j]`.\n\nA request is granted only if the resulting system state is safe — meaning there exists a safe sequence `<P1, P2, ..., Pn>` where every process can obtain its remaining `Need`, finish execution, and release its allocated resources. Safety check complexity is `O(m * n^2)` for `m` resource types and `n` processes. Advantages: Prevents deadlocks without preempting running processes. Limitations: Requires processes to declare their maximum resource demand upfront and assumes a fixed number of resources.",
].join("\f");

const DOC_META = [
  { id: "doc_dbms", name: "DBMS-Normalization.pdf" },
  { id: "doc_ml", name: "ML-Clustering.md" },
  { id: "doc_os", name: "OS-Banker.docx" },
];

describe("Query Processor & Hybrid Lexical/Typo Unit Tests", () => {
  it("classifies intents, resolves follow-ups, decomposes comparisons, and detects ambiguity", () => {
    const comp = processUserQuery({
      question: "Compare K-means clustering vs DBSCAN",
      documents: DOC_META,
    });
    expect(comp.intent).toBe("comparison");
    expect(comp.subQueries.length).toBeGreaterThanOrEqual(3);
    expect(comp.recommendedTopK).toBeGreaterThanOrEqual(8);

    const sum = processUserQuery({
      question: "Summarize DBMS-Normalization.pdf",
      documents: DOC_META,
    });
    expect(sum.intent).toBe("summary");
    expect(sum.mentionedDocumentIds).toContain("doc_dbms");

    const followUp = processUserQuery({
      question: "What about its limitations?",
      history: [
        { role: "user", content: "Explain Banker's Algorithm" },
        {
          role: "assistant",
          content: "Banker's Algorithm prevents deadlock dynamically by checking safe states [1].",
        },
      ],
      documents: DOC_META,
    });
    expect(followUp.isFollowUp).toBe(true);
    expect(followUp.processedQuery).toContain("Banker's Algorithm");

    const ambig = processUserQuery({
      question: "Explain it",
      history: [],
      documents: DOC_META,
    });
    expect(ambig.intent).toBe("ambiguous");
    expect(ambig.isAmbiguous).toBe(true);
  });

  it("matches misspelled technical queries via Levenshtein-1 fuzzy lexical scoring", () => {
    const score = lexicalSimilarity(
      "normaliztion algorithim clustring",
      "Normalization eliminates anomalies while K-Means is a clustering algorithm.",
      "Clustering"
    );
    expect(score).toBeGreaterThan(0.6);
  });
});

describe.skipIf(
  !isGeminiConfigured() || process.env.RUN_LIVE_GEMINI_TESTS !== "true"
)(
  "12-Case RAG Response Quality Evaluation Suite (Live Gemini Pipeline)",
  () => {
    const allChunks: DocumentChunk[] = [];

    async function indexCorpus() {
      if (allChunks.length > 0) return;
      const docs = [
        { id: "doc_dbms", name: "DBMS-Normalization.pdf", text: DOC_DBMS },
        { id: "doc_ml", name: "ML-Clustering.md", text: DOC_ML },
        { id: "doc_os", name: "OS-Banker.docx", text: DOC_OS },
      ];
      for (const d of docs) {
        const drafts = splitTextIntoChunks(d.text, 900, 150);
        const { embeddings } = await embedTexts(drafts.map((c) => c.text));
        drafts.forEach((c, idx) => {
          allChunks.push({
            id: `${d.id}_c${idx}`,
            ownerId: "eval_user",
            documentId: d.id,
            documentName: d.name,
            knowledgeBaseId: "kb_eval",
            chunkIndex: c.chunkIndex,
            pageNumber: c.pageNumber,
            topic: c.topic,
            text: c.text,
            embedding: embeddings[idx],
            tokenEstimate: c.tokenEstimate,
            createdAt: new Date().toISOString(),
          });
        });
      }
    }

    async function runFullRagPipeline(question: string, history: ConversationTurn[] = []) {
      await indexCorpus();
      const processed = processUserQuery({
        question,
        history,
        documents: DOC_META,
        baseTopK: 5,
      });
      const { embeddings } = await embedTexts(processed.subQueries);
      const retrieved = rankChunksByVector({
        query: processed.processedQuery,
        queryEmbedding: embeddings[0],
        subQueryEmbeddings: embeddings.slice(1),
        chunks: allChunks,
        topK: processed.recommendedTopK,
        minScore: 0.28,
        hybridSearch: true,
        reranking: true,
        preferredDocumentIds: processed.mentionedDocumentIds,
        intent: processed.intent,
      });
      const result = await generateGroundedAnswer({
        question,
        processedQuery: processed.processedQuery,
        intent: processed.intent,
        hits: retrieved,
        strictGrounding: true,
        longContext: true,
        citationsEnabled: true,
        reranking: true,
        availableDocNames: DOC_META.map((d) => d.name),
        history: processed.relevantHistory,
      });
      const usedSet = new Set(result.usedCitationNumbers);
      const citedHits = result.notFound
        ? []
        : result.rankedHits.filter((h) => usedSet.has(h.citationNumber));
      return { processed, retrieved, result, citedHits };
    }

    it(
      "Case 1 (Exact factual) & Case 2 (Explanation) & Case 3 (Multi-chunk synthesis)",
      async () => {
        // Case 1: Simple exact factual question
        const c1 = await runFullRagPipeline("What is the formula for Need in Banker's Algorithm?");
        expect(c1.result.notFound).toBe(false);
        expect(c1.result.answer).toMatch(/Max\s*\[?i\]?\[?j\]?\s*-\s*Allocation|Max.*-.*Allocation/i);
        expect(c1.citedHits.some((h) => h.documentName === "OS-Banker.docx")).toBe(true);
        expect(c1.result.finalContext.length).toBeGreaterThan(50);

        // Case 2: Explanation question
        const c2 = await runFullRagPipeline(
          "Explain how Boyce-Codd Normal Form (BCNF) differs from Third Normal Form in simple terms."
        );
        expect(c2.result.notFound).toBe(false);
        expect(c2.result.answer.toLowerCase()).toContain("superkey");
        expect(c2.result.answer.toLowerCase()).toMatch(/prime|transitive|dependency/);
        expect(c2.citedHits.some((h) => h.documentName === "DBMS-Normalization.pdf")).toBe(true);

        // Case 3: Multi-chunk information within same multi-page document (1NF/2NF page 1 + 3NF/BCNF page 2 + steps/trade-offs page 3)
        const c3 = await runFullRagPipeline(
          "Walk me through the steps to normalize a database from 1NF to BCNF and list the advantages and limitations."
        );
        expect(c3.result.notFound).toBe(false);
        expect(c3.result.rankedHits.length).toBeGreaterThanOrEqual(2);
        expect(c3.result.answer.toLowerCase()).toContain("1nf");
        expect(c3.result.answer.toLowerCase()).toContain("bcnf");
        expect(c3.result.answer.toLowerCase()).toMatch(/join|latency|anomal/);
        expect(c3.citedHits.length).toBeGreaterThanOrEqual(2);
      },
      90000
    );

    it(
      "Case 4 (Multi-document) & Case 5 (Follow-up resolution) & Case 6 (Summary request)",
      async () => {
        // Case 4: Multi-document question
        const c4 = await runFullRagPipeline(
          "Across my uploaded documents, what are the time complexities of K-Means, DBSCAN, and Banker's Algorithm?"
        );
        expect(c4.result.notFound).toBe(false);
        const docsCited = new Set(c4.citedHits.map((h) => h.documentName));
        expect(docsCited.has("ML-Clustering.md")).toBe(true);
        expect(docsCited.has("OS-Banker.docx")).toBe(true);
        expect(c4.result.answer).toMatch(/O\(/i);

        // Case 5: Follow-up question referencing previous turn ("What about its limitations?")
        const prevTurn = await runFullRagPipeline("How does Banker's Algorithm avoid deadlock?");
        const c5 = await runFullRagPipeline("What about its limitations?", [
          { role: "user", content: "How does Banker's Algorithm avoid deadlock?" },
          { role: "assistant", content: prevTurn.result.answer },
        ]);
        expect(c5.processed.isFollowUp).toBe(true);
        expect(c5.result.notFound).toBe(false);
        expect(c5.result.answer.toLowerCase()).toMatch(/maximum|upfront|fixed/);
        expect(c5.citedHits.some((h) => h.documentName === "OS-Banker.docx")).toBe(true);

        // Case 6: Summary request for a named file
        const c6 = await runFullRagPipeline("Summarize DBMS-Normalization.pdf");
        expect(c6.processed.intent).toBe("summary");
        expect(c6.result.notFound).toBe(false);
        expect(c6.result.answer.toLowerCase()).toContain("1nf");
        expect(c6.result.answer.toLowerCase()).toContain("3nf");
        expect(c6.result.answer.toLowerCase()).toContain("bcnf");
        expect(c6.citedHits.every((h) => h.documentName === "DBMS-Normalization.pdf")).toBe(true);
      },
      90000
    );

    it(
      "Case 7 (Comparison table) & Case 8 (Paraphrased + misspelled wording) & Case 9 (Not in documents)",
      async () => {
        // Case 7: Comparison request -> expects Markdown table comparing both algorithms
        const c7 = await runFullRagPipeline("Compare K-means clustering vs DBSCAN");
        expect(c7.processed.intent).toBe("comparison");
        expect(c7.result.notFound).toBe(false);
        expect(c7.result.answer).toContain("|"); // Markdown comparison table
        expect(c7.result.answer.toLowerCase()).toContain("k-means");
        expect(c7.result.answer.toLowerCase()).toContain("dbscan");
        expect(c7.citedHits.some((h) => h.documentName === "ML-Clustering.md")).toBe(true);

        // Case 8: Different wording + spelling mistake ("clustring", "lonely outliers")
        const c8 = await runFullRagPipeline(
          "Which clustring technique discovers non-spherical dense groups without picking k upfront and flags lonely outliers?"
        );
        expect(c8.result.notFound).toBe(false);
        expect(c8.result.answer.toLowerCase()).toContain("dbscan");
        expect(c8.citedHits.some((h) => h.documentName === "ML-Clustering.md")).toBe(true);

        // Case 9: Question with NO answer in uploaded documents -> exact not-found + ZERO citations
        const c9 = await runFullRagPipeline(
          "What is the boiling point of liquid helium and who won the 1998 World Cup?"
        );
        expect(c9.result.notFound).toBe(true);
        expect(c9.result.answer).toBe(NOT_FOUND_ANSWER);
        expect(c9.result.usedCitationNumbers).toEqual([]);
        expect(c9.citedHits).toEqual([]);
      },
      90000
    );

    it(
      "Case 10 (Ambiguous question) & Case 11 (Irrelevant retrieved passages filtered) & Case 12 (Long multi-requirement question)",
      async () => {
        // Case 10: Ambiguous question without history -> asks for clarification without hallucinating
        const c10 = await runFullRagPipeline("Explain it", []);
        expect(c10.processed.intent).toBe("ambiguous");
        expect(c10.result.answer.toLowerCase()).toMatch(/clarify|specify|which|topic|document/);

        // Case 11: Directly feed ONLY irrelevant retrieved passages to reranker + generator
        // Verifies reranker drops ALL off-topic chunks BEFORE sending context to Gemini!
        const irrelevantHits = [
          {
            citationNumber: 1,
            chunkId: "irr_1",
            documentId: "doc_os",
            documentName: "OS-Banker.docx",
            chunkIndex: 0,
            pageNumber: 1,
            topic: "Banker's Algorithm",
            text: "Banker's Algorithm prevents deadlock dynamically by checking safe states.",
            semanticScore: 0.42,
            lexicalScore: 0.05,
            combinedScore: 0.35,
          },
          {
            citationNumber: 2,
            chunkId: "irr_2",
            documentId: "doc_ml",
            documentName: "ML-Clustering.md",
            chunkIndex: 0,
            pageNumber: 1,
            topic: "K-Means",
            text: "K-Means partitions data points into k spherical clusters using centroids.",
            semanticScore: 0.39,
            lexicalScore: 0.0,
            combinedScore: 0.31,
          },
        ];
        const rerankedIrrelevant = await rerankPassages({
          question: "How do you bake a sourdough loaf with 75% hydration?",
          hits: irrelevantHits,
          intent: "factual",
        });
        expect(rerankedIrrelevant.keptHits).toEqual([]);
        expect(rerankedIrrelevant.debugCandidates.every((c) => c.kept === false)).toBe(true);

        const c11 = await generateGroundedAnswer({
          question: "How do you bake a sourdough loaf with 75% hydration?",
          hits: irrelevantHits,
          strictGrounding: true,
          longContext: true,
          reranking: true,
          history: [],
        });
        expect(c11.notFound).toBe(true);
        expect(c11.answer).toBe(NOT_FOUND_ANSWER);
        expect(c11.finalContext).toBe(""); // Never sent irrelevant context to Gemini answer model!
        expect(c11.usedCitationNumbers).toEqual([]);

        // Case 12: Long question with multiple requirements (formula + steps + comparison + limitations)
        const c12 = await runFullRagPipeline(
          "I am preparing for my Machine Learning exam and need a thorough answer based strictly on my uploaded notes: first, write down the exact K-Means objective formula and explain its variables; second, list the step-by-step algorithm of K-Means; third, explain how DBSCAN handles hyperparameters and outliers differently from K-Means; and finally, summarize one limitation of each algorithm with accurate citations."
        );
        expect(c12.result.notFound).toBe(false);
        expect(c12.result.answer.toLowerCase()).toContain("k-means");
        expect(c12.result.answer.toLowerCase()).toContain("dbscan");
        expect(c12.result.answer.toLowerCase()).toMatch(/eps|minpts/);
        expect(c12.result.answer.toLowerCase()).toMatch(/centroid|wcss|sum/);
        expect(c12.citedHits.length).toBeGreaterThanOrEqual(2);
      },
      90000
    );
  }
);
