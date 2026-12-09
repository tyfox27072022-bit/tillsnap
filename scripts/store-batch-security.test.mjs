import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedMutationSql } from "../cloudflare/store.mjs";

test("allows parameterized DML on the store's application tables", () => {
  assert.equal(isAllowedMutationSql("insert into memberships (user_id, shop_id, role) values ($1, $2, 'staff')"), true);
  assert.equal(isAllowedMutationSql("UPDATE products SET stock = $1 WHERE shop_id = $2"), true);
  assert.equal(isAllowedMutationSql("delete from memberships where user_id = $1"), true);
});

test("rejects reads, unknown tables, DDL, chaining, and SQL comments in mutation batches", () => {
  assert.equal(isAllowedMutationSql("select * from products"), false);
  assert.equal(isAllowedMutationSql("delete from auth_users where id = $1"), false);
  assert.equal(isAllowedMutationSql("drop table products"), false);
  assert.equal(isAllowedMutationSql("delete from products; delete from shops"), false);
  assert.equal(isAllowedMutationSql("delete from products -- bypass"), false);
  assert.equal(isAllowedMutationSql(""), false);
});
