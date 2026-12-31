// Neo4j 电信计费本体示例导入脚本（由 manifest 自动生成）
UNWIND $rows AS row
MERGE (c:Customer {customer_id: row.customer_id}) SET c += row.props;