-- Attendee requests are private order correspondence, not payment receipts.
-- Deleting an order removes its correspondence while the minimal financial
-- ledger retains only the provider reconciliation identity from migration 0017.
CREATE TABLE event_refund_requests (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
  payment_id text NOT NULL REFERENCES event_payments(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  amount integer NOT NULL CHECK (amount>0),
  reason text NOT NULL CHECK (length(reason) BETWEEN 5 AND 1500),
  policy text NOT NULL,
  policy_deadline timestamptz,
  within_policy boolean,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested','declined','submitted')),
  response text NOT NULL DEFAULT '' CHECK (length(response)<=1500),
  refund_id text REFERENCES event_payment_refunds(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state='submitted')=(refund_id IS NOT NULL))
);
CREATE INDEX event_refund_requests_order ON event_refund_requests(order_id,created_at DESC);
CREATE UNIQUE INDEX event_refund_requests_pending ON event_refund_requests(order_id) WHERE state='requested';
CREATE INDEX event_payments_finance ON event_payments(owner_id,mode,created_at DESC,id DESC);
CREATE INDEX event_payments_finance_organization ON event_payments(owner_id,organization_id,mode,created_at DESC);

CREATE FUNCTION irsal_request_refund(event_key text,manage_digest text,request_key text,digest text,expected_revision integer,requested_amount integer,request_reason text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; o event_orders%ROWTYPE; p event_payments%ROWTYPE; q event_refund_requests%ROWTYPE; starts timestamptz; deadline timestamptz; eligible boolean;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key FOR UPDATE;
  IF NOT FOUND OR r.state='draft' OR NOT EXISTS(SELECT 1 FROM studio_users WHERE id=r.owner_id AND enabled=1) OR NOT EXISTS(SELECT 1 FROM campaigns WHERE id=event_key AND NOT COALESCE((payload->>'archived')::boolean,false)) THEN RAISE EXCEPTION 'This event is unavailable.' USING ERRCODE='P0001'; END IF;
  SELECT * INTO o FROM event_orders WHERE event_id=event_key AND manage_hash=manage_digest;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM event_payments WHERE order_id=o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This order has no payment to refund.' USING ERRCODE='P0001'; END IF;
  SELECT * INTO q FROM event_refund_requests WHERE id=request_key;
  IF FOUND THEN
    IF q.order_id<>o.id OR q.request_hash<>digest THEN RAISE EXCEPTION 'This refund request changed. Refresh your confirmation.' USING ERRCODE='P0001'; END IF;
    RETURN q.id;
  END IF;
  IF p.revision<>expected_revision OR p.state<>'paid' OR requested_amount<=0 OR requested_amount>p.amount-p.refunded OR p.provider_pending>0 OR EXISTS(SELECT 1 FROM event_payment_refunds WHERE payment_id=p.id AND state IN ('pending','unknown')) THEN RAISE EXCEPTION 'The payment changed or a refund is already pending. Refresh your confirmation.' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM event_refund_requests WHERE order_id=o.id AND state='requested') THEN RAISE EXCEPTION 'A refund request is already waiting for the organizer.' USING ERRCODE='P0001'; END IF;
  IF (SELECT count(*) FROM event_refund_requests WHERE order_id=o.id)>=10 THEN RAISE EXCEPTION 'Contact the organizer about this order.' USING ERRCODE='P0001'; END IF;
  starts:=COALESCE((r.ticketing->>'startsAt')::timestamptz,(r.snapshot->>'startsAt')::timestamptz);
  IF p.refund_policy='no_refunds' THEN eligible:=false;
  ELSIF p.refund_policy IN ('1_day','7_days','30_days') AND starts IS NOT NULL THEN
    deadline:=starts-make_interval(days=>CASE p.refund_policy WHEN '1_day' THEN 1 WHEN '7_days' THEN 7 ELSE 30 END);
    eligible:=now()<=deadline;
  END IF;
  -- Outside-policy requests are still reviewable; a date rule does not decide
  -- event-cancellation exceptions or statutory rights.
  INSERT INTO event_refund_requests(id,order_id,payment_id,request_hash,amount,reason,policy,policy_deadline,within_policy)
    VALUES(request_key,o.id,p.id,digest,requested_amount,request_reason,p.refund_policy,deadline,eligible);
  RETURN request_key;
END $$;

CREATE FUNCTION irsal_decline_refund_request(payment_key text,owner_key text,request_key text,expected_revision integer,reply text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p event_payments%ROWTYPE; q event_refund_requests%ROWTYPE;
BEGIN
  SELECT * INTO p FROM event_payments WHERE id=payment_key AND owner_id=owner_key;
  PERFORM 1 FROM event_registrations WHERE event_id=p.event_id FOR UPDATE;
  SELECT * INTO p FROM event_payments WHERE id=payment_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO q FROM event_refund_requests WHERE id=request_key AND payment_id=p.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found.' USING ERRCODE='42501'; END IF;
  IF q.state='declined' AND q.revision=expected_revision+1 AND q.response=reply THEN RETURN; END IF;
  IF q.revision<>expected_revision OR (q.state<>'requested' AND NOT(q.state='submitted' AND EXISTS(SELECT 1 FROM event_payment_refunds WHERE id=q.refund_id AND state='failed'))) THEN RAISE EXCEPTION 'This refund request changed. Refresh the order.' USING ERRCODE='P0001'; END IF;
  IF length(trim(reply))<5 OR length(reply)>1500 THEN RAISE EXCEPTION 'Add a reply for the buyer.' USING ERRCODE='P0001'; END IF;
  UPDATE event_refund_requests SET state='declined',refund_id=NULL,response=reply,revision=revision+1,updated_at=now() WHERE id=q.id;
END $$;

CREATE FUNCTION irsal_prepare_requested_refund(payment_key text,owner_key text,expected_payment_revision integer,refund_key text,digest text,refund_amount integer,cancel_admissions boolean,refund_reason text,request_key text,expected_request_revision integer,reply text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE p event_payments%ROWTYPE; q event_refund_requests%ROWTYPE;
BEGIN
  SELECT * INTO p FROM event_payments WHERE id=payment_key AND owner_id=owner_key;
  PERFORM 1 FROM event_registrations WHERE event_id=p.event_id FOR UPDATE;
  SELECT * INTO p FROM event_payments WHERE id=payment_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO q FROM event_refund_requests WHERE id=request_key AND payment_id=p.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found.' USING ERRCODE='42501'; END IF;
  IF q.refund_id=refund_key THEN
    RETURN irsal_prepare_refund(payment_key,owner_key,expected_payment_revision,refund_key,digest,refund_amount,cancel_admissions,refund_reason);
  END IF;
  IF q.revision<>expected_request_revision OR (q.state<>'requested' AND NOT(q.state='submitted' AND EXISTS(SELECT 1 FROM event_payment_refunds WHERE id=q.refund_id AND state='failed'))) THEN RAISE EXCEPTION 'This refund request changed. Refresh the order.' USING ERRCODE='P0001'; END IF;
  IF refund_amount>q.amount OR length(reply)>1500 THEN RAISE EXCEPTION 'Review the requested amount and reply.' USING ERRCODE='P0001'; END IF;
  PERFORM irsal_prepare_refund(payment_key,owner_key,expected_payment_revision,refund_key,digest,refund_amount,cancel_admissions,refund_reason);
  UPDATE event_refund_requests SET state='submitted',refund_id=refund_key,response=reply,revision=revision+1,updated_at=now() WHERE id=q.id;
  RETURN refund_key;
END $$;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_refund_requests TO irsal_runtime; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_refund_requests TO irsal_local_runtime; END IF;
END $$;
