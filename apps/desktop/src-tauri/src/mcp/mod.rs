//! MCP (Model Context Protocol) integration: dynamic tool extension.
//!
//! Connects to MCP servers via stdio or HTTP transport, discovers tools,
//! and registers them as `mcp_{server}_{tool}` in the ToolRegistry.

pub mod transport;
pub mod schema;
pub mod manager;
