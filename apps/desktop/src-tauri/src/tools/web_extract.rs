//! web_extract tool: fetch URL content and convert HTML to readable Markdown.
//!
//! Zero API-key implementation using reqwest + scraper.
//! Handles static HTML pages (blogs, docs, wikis, Stack Overflow, GitHub READMEs).
//! Does NOT handle JavaScript-rendered SPAs or pages behind login walls.

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use crate::tools::util::char_boundary;
use async_trait::async_trait;
use scraper::{Html, Selector};
use std::net::IpAddr;
use std::sync::OnceLock;
use std::time::Duration;

const MAX_URLS: usize = 5;
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024; // 2 MB
const MAX_CONTENT_CHARS: usize = 50_000;
const REQUEST_TIMEOUT_SECS: u64 = 30;
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

pub struct WebExtractTool;

#[async_trait]
impl Tool for WebExtractTool {
    fn name(&self) -> &str {
        "web_extract"
    }

    fn description(&self) -> &str {
        "Extract content from web page URLs and return as readable text. \
         Works with static HTML pages (docs, blogs, wikis, Stack Overflow, GitHub). \
         Returns page content in plain text with basic formatting. \
         Pages over 50K chars are truncated. Max 5 URLs per call. \
         Does NOT work with JavaScript-rendered SPAs or login-protected pages."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "urls": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "List of URLs to extract content from (max 5)",
                    "maxItems": MAX_URLS
                }
            },
            "required": ["urls"]
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let urls = args["urls"]
            .as_array()
            .ok_or_else(|| tool_err("Missing required parameter: urls (array)"))?;

        if urls.is_empty() {
            return Err(tool_err("urls array is empty"));
        }

        let urls: Vec<&str> = urls
            .iter()
            .take(MAX_URLS)
            .filter_map(|v| v.as_str())
            .collect();

        if urls.is_empty() {
            return Err(tool_err("No valid URL strings in array"));
        }

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .user_agent(USER_AGENT)
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .map_err(|e| tool_err(&format!("HTTP client init failed: {e}")))?;

        let mut results = Vec::new();

        for url in &urls {
            let result = extract_single_url(&client, url).await;
            results.push(result);
        }

        let output = serde_json::json!({ "results": results });
        Ok(serde_json::to_string_pretty(&output).unwrap_or_default())
    }
}

async fn extract_single_url(client: &reqwest::Client, url: &str) -> serde_json::Value {
    // Validate URL scheme
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return error_result(url, "Only http:// and https:// URLs are supported");
    }

    // SSRF protection: parse and reject private/internal addresses
    if let Err(msg) = check_ssrf(url) {
        return error_result(url, &msg);
    }

    // Fetch
    let response = match client.get(url).send().await {
        Ok(r) => r,
        Err(e) => return error_result(url, &format!("Request failed: {e}")),
    };

    let status = response.status();
    if !status.is_success() {
        return error_result(url, &format!("HTTP {status}"));
    }

    // Check content type
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    if !content_type.contains("text/html")
        && !content_type.contains("text/plain")
        && !content_type.contains("application/xhtml")
    {
        return error_result(
            url,
            &format!("Unsupported content type: {content_type}. This tool only handles HTML/text pages."),
        );
    }

    // Read body with size limit
    let bytes = match response.bytes().await {
        Ok(b) => b,
        Err(e) => return error_result(url, &format!("Failed to read response body: {e}")),
    };

    if bytes.len() > MAX_RESPONSE_BYTES {
        return error_result(
            url,
            &format!(
                "Response too large ({:.1}MB > 2MB limit)",
                bytes.len() as f64 / 1_048_576.0
            ),
        );
    }

    let html_str = String::from_utf8_lossy(&bytes);

    if content_type.contains("text/plain") {
        let mut text = html_str.into_owned();
        if text.len() > MAX_CONTENT_CHARS {
            let end = char_boundary(&text, MAX_CONTENT_CHARS);
            text.truncate(end);
            text.push_str("\n\n[content truncated]");
        }
        return serde_json::json!({
            "url": url,
            "title": "",
            "content": text
        });
    }

    // Parse HTML and extract content
    let document = Html::parse_document(&html_str);
    let title = extract_title(&document);
    let mut content = extract_main_content(&document);

    // Strip base64 images
    content = clean_base64_images(&content);

    // Truncate if needed
    if content.len() > MAX_CONTENT_CHARS {
        let end = char_boundary(&content, MAX_CONTENT_CHARS);
        content.truncate(end);
        content.push_str("\n\n[content truncated]");
    }

    serde_json::json!({
        "url": url,
        "title": title,
        "content": content
    })
}

fn error_result(url: &str, error: &str) -> serde_json::Value {
    serde_json::json!({
        "url": url,
        "title": "",
        "content": "",
        "error": error
    })
}

fn check_ssrf(url: &str) -> std::result::Result<(), String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("Invalid URL: {e}"))?;

    let host = parsed.host_str().unwrap_or("");
    if host.is_empty() {
        return Err("URL has no host".into());
    }

    // Block obvious private hosts
    let host_lower = host.to_lowercase();
    if host_lower == "localhost"
        || host_lower == "127.0.0.1"
        || host_lower == "::1"
        || host_lower == "0.0.0.0"
        || host_lower.ends_with(".local")
        || host_lower.ends_with(".internal")
    {
        return Err("Blocked: URL targets a private or internal address".into());
    }

    // Check if host is an IP address in private ranges
    if let Ok(ip) = host.parse::<IpAddr>() {
        let is_private = match ip {
            IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
            IpAddr::V6(v6) => v6.is_loopback(),
        };
        if is_private {
            return Err("Blocked: URL targets a private or internal network address".into());
        }
    }

    Ok(())
}

fn extract_title(document: &Html) -> String {
    Selector::parse("title")
        .ok()
        .and_then(|sel| document.select(&sel).next())
        .map(|el| el.text().collect::<String>().trim().to_string())
        .unwrap_or_default()
}

fn extract_main_content(document: &Html) -> String {
    // Try content-rich selectors in priority order
    let content_selectors = [
        "article",
        "main",
        "[role=\"main\"]",
        ".post-content",
        ".entry-content",
        ".article-content",
        ".markdown-body",
        "#readme",
        "#content",
        ".content",
    ];

    for selector_str in &content_selectors {
        if let Ok(sel) = Selector::parse(selector_str) {
            let elements: Vec<_> = document.select(&sel).collect();
            if !elements.is_empty() {
                let mut output = String::new();
                for el in elements {
                    render_element_to_text(&el, &mut output, 0);
                }
                let cleaned = clean_text(&output);
                if cleaned.len() > 200 {
                    return cleaned;
                }
            }
        }
    }

    // Fallback: extract from <body>
    if let Ok(sel) = Selector::parse("body") {
        if let Some(body) = document.select(&sel).next() {
            let mut output = String::new();
            render_element_to_text(&body, &mut output, 0);
            return clean_text(&output);
        }
    }

    String::new()
}

fn render_element_to_text(element: &scraper::ElementRef, output: &mut String, depth: usize) {
    let tag = element.value().name();
    if matches!(
        tag,
        "script" | "style" | "nav" | "footer" | "header" | "aside" | "noscript" | "svg" | "iframe"
    ) {
        return;
    }

    if depth > 50 {
        return;
    }

    match tag {
        "h1" => {
            output.push_str("\n\n# ");
            collect_text(element, output);
            output.push('\n');
        }
        "h2" => {
            output.push_str("\n\n## ");
            collect_text(element, output);
            output.push('\n');
        }
        "h3" => {
            output.push_str("\n\n### ");
            collect_text(element, output);
            output.push('\n');
        }
        "h4" | "h5" | "h6" => {
            output.push_str("\n\n#### ");
            collect_text(element, output);
            output.push('\n');
        }
        "p" | "div" | "section" => {
            output.push_str("\n\n");
            for child in element.children() {
                if let Some(text) = child.value().as_text() {
                    output.push_str(text.trim());
                } else if let Some(el) = scraper::ElementRef::wrap(child) {
                    render_element_to_text(&el, output, depth + 1);
                }
            }
        }
        "br" => output.push('\n'),
        "hr" => output.push_str("\n\n---\n\n"),
        "li" => {
            output.push_str("\n- ");
            collect_text(element, output);
        }
        "pre" => {
            let text: String = element.text().collect();
            output.push_str("\n```\n");
            output.push_str(text.trim());
            output.push_str("\n```\n");
        }
        "code" => {
            let text: String = element.text().collect();
            let text = text.trim();
            if !text.is_empty() {
                output.push('`');
                output.push_str(text);
                output.push('`');
            }
        }
        "a" => {
            let text: String = element.text().collect();
            let href = element.value().attr("href").unwrap_or("");
            let text = text.trim();
            if !text.is_empty() && !href.is_empty() && href.starts_with("http") {
                output.push('[');
                output.push_str(text);
                output.push_str("](");
                output.push_str(href);
                output.push(')');
            } else if !text.is_empty() {
                output.push_str(text);
            }
        }
        "strong" | "b" => {
            let text: String = element.text().collect();
            let text = text.trim();
            if !text.is_empty() {
                output.push_str("**");
                output.push_str(text);
                output.push_str("**");
            }
        }
        "em" | "i" => {
            let text: String = element.text().collect();
            let text = text.trim();
            if !text.is_empty() {
                output.push('*');
                output.push_str(text);
                output.push('*');
            }
        }
        "blockquote" => {
            output.push_str("\n\n> ");
            let text: String = element.text().collect();
            output.push_str(&text.trim().replace('\n', "\n> "));
            output.push('\n');
        }
        "img" => {
            // Skip images entirely, just note alt text if present
            if let Some(alt) = element.value().attr("alt") {
                if !alt.is_empty() {
                    output.push_str(&format!("[image: {alt}]"));
                }
            }
        }
        "table" => {
            output.push_str("\n\n");
            for child in element.children() {
                if let Some(el) = scraper::ElementRef::wrap(child) {
                    render_element_to_text(&el, output, depth + 1);
                }
            }
        }
        "tr" => {
            output.push_str("| ");
            for child in element.children() {
                if let Some(el) = scraper::ElementRef::wrap(child) {
                    collect_text(&el, output);
                    output.push_str(" | ");
                }
            }
            output.push('\n');
        }
        _ => {
            for child in element.children() {
                if let Some(text) = child.value().as_text() {
                    let t = text.trim();
                    if !t.is_empty() {
                        if !output.is_empty() && !output.ends_with(' ') && !output.ends_with('\n') {
                            output.push(' ');
                        }
                        output.push_str(t);
                    }
                } else if let Some(el) = scraper::ElementRef::wrap(child) {
                    render_element_to_text(&el, output, depth + 1);
                }
            }
        }
    }
}

fn collect_text(element: &scraper::ElementRef, output: &mut String) {
    let text: String = element.text().collect();
    output.push_str(text.trim());
}

fn clean_text(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut blank_lines = 0u32;

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            blank_lines += 1;
            if blank_lines <= 2 {
                result.push('\n');
            }
        } else {
            blank_lines = 0;
            result.push_str(trimmed);
            result.push('\n');
        }
    }

    result.trim().to_string()
}

fn base64_image_regex() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"data:image/[^;]+;base64,[A-Za-z0-9+/=]+").unwrap())
}

fn clean_base64_images(text: &str) -> String {
    base64_image_regex()
        .replace_all(text, "[BASE64_IMAGE_REMOVED]")
        .into_owned()
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "web_extract".into(),
        message: msg.into(),
    }
}
