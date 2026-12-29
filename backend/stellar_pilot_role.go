package main

import (
	"context"
	"errors"
	"net/url"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const stellarPilotRole = "dockbench_stellar_qa_runtime"

func provisionStellarPilot(ctx context.Context, db *pgxpool.Pool, uid, email, output string) error {
	if err := requireStellarTestnetDB(ctx, db); err != nil {
		return err
	}
	if uid == "" || email == "" {
		return errors.New("missing isolated QA account settings")
	}
	conn, err := url.Parse(os.Getenv("DATABASE_URL"))
	if err != nil || conn.Hostname() == "" || (conn.Query().Get("sslmode") != "require" && conn.Query().Get("sslmode") != "verify-full") {
		return errors.New("the pilot owner connection requires a TLS database URL")
	}
	file, err := os.OpenFile(output, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("could not create the private pilot role environment file")
	}
	defer file.Close()
	var success bool
	defer func() {
		if !success {
			_ = os.Remove(output)
		}
	}()
	password := id() + id()
	if err := migrate(ctx, db); err != nil {
		return errors.New("isolated Neon migration failed")
	}
	err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "INSERT INTO users (id,email,password_hash) VALUES ($1,$2,''::bytea) ON CONFLICT DO NOTHING", uid, email); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "CREATE ROLE "+stellarPilotRole+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '"+password+"'"); err != nil {
			return err
		}
		for _, statement := range []string{
			"GRANT CONNECT ON DATABASE dockbench_stellar_testnet TO " + stellarPilotRole,
			"GRANT USAGE ON SCHEMA public TO " + stellarPilotRole,
			"GRANT SELECT (id,email) ON users TO " + stellarPilotRole,
			"GRANT SELECT,INSERT,UPDATE ON stellar_testnet_demo_sessions TO " + stellarPilotRole,
			"GRANT SELECT,INSERT ON stellar_testnet_settlements TO " + stellarPilotRole,
			"GRANT SELECT,INSERT ON stellar_testnet_faucet_claims TO " + stellarPilotRole,
			"GRANT UPDATE (status) ON stellar_testnet_faucet_claims TO " + stellarPilotRole,
		} {
			if _, err := tx.Exec(ctx, statement); err != nil {
				return err
			}
		}
		conn.User = url.UserPassword(stellarPilotRole, password)
		options := conn.Query()
		options.Set("pool_max_conns", "2")
		conn.RawQuery = options.Encode()
		if _, err := file.WriteString("DATABASE_URL=" + conn.String() + "\nDOCKBENCH_STELLAR_PRIVY_RESTRICTED_ROLE=1\n"); err != nil {
			return err
		}
		return file.Sync()
	})
	if err != nil {
		return errors.New("isolated Neon role or account provisioning failed")
	}
	success = true
	return nil
}
