-- Creates isolated logical databases on a single PostgreSQL server (Phase 1)
-- Production: run equivalent CREATE DATABASE statements on AWS RDS PostgreSQL

CREATE DATABASE infliq_auth;
CREATE DATABASE infliq_social;
CREATE DATABASE infliq_posts;
CREATE DATABASE infliq_engagement;
CREATE DATABASE infliq_admin;
CREATE DATABASE infliq_payments;
