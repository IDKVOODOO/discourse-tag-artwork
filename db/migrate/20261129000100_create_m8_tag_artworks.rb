# frozen_string_literal: true
class CreateM8TagArtworks < ActiveRecord::Migration[7.2]
  def change
    create_table :m8_tag_artworks do |t|
      t.references :tag, null: false, index: { unique: true }, foreign_key: { on_delete: :cascade }
      t.bigint :logo_id
      t.bigint :banner_id
    end
    add_foreign_key :m8_tag_artworks, :uploads, column: :logo_id
    add_foreign_key :m8_tag_artworks, :uploads, column: :banner_id
  end
end
