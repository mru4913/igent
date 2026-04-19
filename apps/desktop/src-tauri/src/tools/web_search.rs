//! web_search tool: search the web via DuckDuckGo HTML endpoint.
//!
//! Zero API-key implementation. Posts to https://html.duckduckgo.com/html/
//! and parses the result HTML with `scraper`. Rate limited to 1 req/sec
//! with rotating User-Agent.

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use scraper::{Html, Selector};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const REQUEST_TIMEOUT_SECS: u64 = 15;
const MIN_INTERVAL: Duration = Duration::from_millis(1200);
const MAX_RESULTS: usize = 10;
const DDG_URL: &str = "https://html.duckduckgo.com/html/";

static LAST_REQUEST: OnceLock<Mutex<Instant>> = OnceLock::new();

const USER_AGENTS: &[&str] = &[
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
];

fn pick_ua() -> &'static str {
    let idx = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as usize;
    USER_AGENTS[idx % USER_AGENTS.len()]
}

async fn rate_limit_guard() {
    let lock = LAST_REQUEST.get_or_init(|| Mutex::new(Instant::now() - MIN_INTERVAL));
    let sleep_duration = {
        let mut last = match lock.lock() {
            Ok(g) => g,
            Err(e) => e.into_inner(),
        };
        let elapsed = last.elapsed();
        let delay = if elapsed < MIN_INTERVAL {
            Some(MIN_INTERVAL - elapsed)
        } else {
            None
        };
        *last = Instant::now();
        delay
    };
    if let Some(d) = sleep_duration {
        tokio::time::sleep(d).await;
    }
}

pub struct WebSearchTool;

#[async_trait]
impl Tool for WebSearchTool {
    fn name(&self) -> &str {
        "web_search"
    }

    fn description(&self) -> &str {
        "Search the web for information on any topic. Returns up to 5 relevant results \
         with titles, URLs, and descriptions. Use web_extract to get full page content \
         from specific URLs found in search results."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The search query to look up on the web"
                },
                "limit": {
                    "type": "integer",
                    "description": "Max results to return (default 5, max 10)",
                    "minimum": 1,
                    "maximum": MAX_RESULTS
                }
            },
            "required": ["query"]
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let query = args["query"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: query"))?
            .trim();

        if query.is_empty() {
            return Err(tool_err("query is empty"));
        }

        let limit = args["limit"]
            .as_u64()
            .unwrap_or(5)
            .min(MAX_RESULTS as u64) as usize;

        rate_limit_guard().await;

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .user_agent(pick_ua())
            .redirect(reqwest::redirect::Policy::limited(3))
            .build()
            .map_err(|e| tool_err(&format!("HTTP client error: {e}")))?;

        let response = client
            .post(DDG_URL)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(format!("q={}&b=", urlencoding::encode(query)))
            .send()
            .await
            .map_err(|e| tool_err(&format!("Search request failed: {e}")))?;

        if !response.status().is_success() {
            return Err(tool_err(&format!("DuckDuckGo returned HTTP {}", response.status())));
        }

        let html = response
            .text()
            .await
            .map_err(|e| tool_err(&format!("Failed to read response: {e}")))?;

        let results = parse_ddg_results(&html, limit);

        let output = serde_json::json!({
            "success": true,
            "data": { "web": results }
        });
        Ok(serde_json::to_string(&output).unwrap_or_default())
    }
}

fn parse_ddg_results(html: &str, limit: usize) -> Vec<serde_json::Value> {
    let document = Html::parse_document(html);
    let mut results = Vec::new();

    // DuckDuckGo HTML uses .result class for each result
    let result_sel = match Selector::parse(".result") {
        Ok(s) => s,
        Err(_) => return results,
    };
    let title_sel = Selector::parse(".result__title .result__a").ok();
    let snippet_sel = Selector::parse(".result__snippet").ok();
    let url_sel = Selector::parse(".result__url").ok();

    for (i, el) in document.select(&result_sel).enumerate() {
        if i >= limit {
            break;
        }

        let title = title_sel
            .as_ref()
            .and_then(|s| el.select(s).next())
            .map(|e| e.text().collect::<String>().trim().to_string())
            .unwrap_or_default();

        let url = title_sel
            .as_ref()
            .and_then(|s| el.select(s).next())
            .and_then(|e| e.value().attr("href"))
            .map(|href| extract_real_url(href))
            .unwrap_or_default();

        let description = snippet_sel
            .as_ref()
            .and_then(|s| el.select(s).next())
            .map(|e| e.text().collect::<String>().trim().to_string())
            .unwrap_or_default();

        // Fallback URL from .result__url element
        let url = if url.is_empty() {
            url_sel
                .as_ref()
                .and_then(|s| el.select(s).next())
                .map(|e| {
                    let u = e.text().collect::<String>().trim().to_string();
                    if !u.starts_with("http") {
                        format!("https://{u}")
                    } else {
                        u
                    }
                })
                .unwrap_or_default()
        } else {
            url
        };

        if title.is_empty() && url.is_empty() {
            continue;
        }

        results.push(serde_json::json!({
            "title": title,
            "url": url,
            "description": description,
            "position": results.len() + 1
        }));
    }

    results
}

/// DuckDuckGo wraps URLs in a redirect: //duckduckgo.com/l/?uddg=<encoded_url>&...
/// Extract the real destination URL.
fn extract_real_url(href: &str) -> String {
    if let Some(pos) = href.find("uddg=") {
        let rest = &href[pos + 5..];
        let end = rest.find('&').unwrap_or(rest.len());
        let encoded = &rest[..end];
        urlencoding::decode(encoded)
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| encoded.to_string())
    } else if href.starts_with("http") {
        href.to_string()
    } else if href.starts_with("//") {
        format!("https:{href}")
    } else {
        href.to_string()
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "web_search".into(),
        message: msg.into(),
    }
}
