# frozen_string_literal: true
# name: discourse-tag-artwork
# about: Manage tag logos and banner images from the tag editor
# version: 1.0.0
# authors: M8WTF

after_initialize do
  class ::M8TagArtwork < ActiveRecord::Base
    self.table_name = "m8_tag_artworks"
    belongs_to :logo, class_name: "Upload", optional: true
    belongs_to :banner, class_name: "Upload", optional: true
    has_many :upload_references, as: :target, dependent: :delete_all

    def self.for_tag(tag)
      art = find_by(tag_id: tag.id)
      { logo: art&.logo&.url, banner: art&.banner&.url }
    end
  end

  Tag.has_one :m8_tag_artwork, class_name: "M8TagArtwork", dependent: :destroy
  add_to_serializer(:site, :m8_tag_artwork_enabled) { true }
  %i[tag_settings detailed_tag].each do |serializer|
    add_to_serializer(serializer, :m8_artwork) { M8TagArtwork.for_tag(object) }
  end

  TagsController.around_action only: :update_settings do |controller, action|
    changes = controller.params.dig(:tag_settings, :m8_artwork)
    if changes.nil?
      action.call
      next
    end
    raise Discourse::InvalidParameters unless changes.is_a?(ActionController::Parameters)
    tag = Tag.find(controller.params[:tag_id])
    controller.guardian.ensure_can_edit_tag!(tag)
    tag.with_lock do
      artwork = M8TagArtwork.find_or_initialize_by(tag_id: tag.id)
      %i[logo banner].each do |field|
        next unless changes.key?(field)
        id = changes[field]
        upload = nil
        unless id.nil?
          upload = Upload.find_by(id: id, user_id: controller.current_user.id)
          unless upload && !upload.secure && upload.width.to_i.positive? &&
                   upload.height.to_i.positive? && %w[jpg jpeg png gif webp].include?(upload.extension.to_s.downcase)
            raise Discourse::InvalidParameters, "Invalid tag image"
          end
        end
        artwork.public_send("#{field}=", upload)
      end
      if artwork.logo_id || artwork.banner_id
        artwork.save!
        UploadReference.ensure_exist!(target: artwork, upload_ids: [artwork.logo_id, artwork.banner_id])
      elsif artwork.persisted?
        artwork.destroy!
      end
      action.call
      raise ActiveRecord::Rollback unless controller.response.successful?
    end
  end
end
