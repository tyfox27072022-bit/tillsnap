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

test("rejects subqueries and joins that could read outside the mutation target", () => {
  assert.equal(
    isAllowedMutationSql("insert into products (name) select email from users"),
    false,
  );
  assert.equal(
    isAllowedMutationSql("update products set name = (select email from users where users.id = products.id)"),
    false,
  );
  assert.equal(
    isAllowedMutationSql("update products set stock = 0 from memberships where memberships.shop_id = products.shop_id"),
    false,
  );
  assert.equal(
    isAllowedMutationSql("delete from products where id in (select product_id from private_records)"),
    false,
  );
});

test("allows ordinary mutations when words like select/from appear only in string values", () => {
  assert.equal(
    isAllowedMutationSql("insert into products (name) values ('select from private_records')"),
    true,
  );
});
